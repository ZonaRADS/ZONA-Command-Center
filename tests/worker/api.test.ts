/**
 * Worker API integration tests. Runs the real request handler against a real local D1 (SQLite via
 * Miniflare, through wrangler's getPlatformProxy). No network access and no Cloudflare account needed.
 */
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import worker, { type Env } from '../../worker/index';

let proxy: Awaited<ReturnType<typeof getPlatformProxy>>;
let baseEnv: Env;

beforeAll(async () => {
  proxy = await getPlatformProxy({ configPath: 'wrangler.jsonc', persist: false });
  const db = (proxy.env as unknown as Env).DB;
  const sql = readFileSync('migrations/0001_init.sql', 'utf8')
    .replace(/--.*$/gm, '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  await db.batch(sql.map((s) => db.prepare(s)));
  baseEnv = { ...(proxy.env as unknown as Env), ASSETS: { fetch: async () => new Response('asset') } as unknown as Fetcher };
}, 60_000);

afterAll(async () => {
  await proxy?.dispose();
});

const prodEnv = (extra: Partial<Env> = {}): Env => ({ ...baseEnv, ENVIRONMENT: 'production', SETUP_TOKEN: 'x'.repeat(40), RP_ID: 'localhost', APP_ORIGIN: 'http://localhost:8787', ...extra });
const devEnv = (extra: Partial<Env> = {}): Env => ({ ...baseEnv, ENVIRONMENT: 'development', DEV_AUTH_BYPASS: 'true', RP_ID: 'localhost', APP_ORIGIN: 'http://localhost:8787', ...extra });

async function call(env: Env, path: string, init: RequestInit & { host?: string } = {}) {
  const host = init.host ?? 'http://localhost:8787';
  const headers = new Headers(init.headers);
  if (init.method && init.method !== 'GET' && !headers.has('x-zona-request')) headers.set('x-zona-request', '1');
  const res = await worker.fetch(new Request(`${host}${path}`, { ...init, headers }), env);
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, headers: res.headers, body: body as Record<string, unknown> };
}

describe('authentication and access control', () => {
  it('health check is public and leaks nothing private', async () => {
    const r = await call(prodEnv(), '/api/health');
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['ok', 'service', 'time']);
  });

  it('rejects unauthenticated access to every private endpoint (fails closed)', async () => {
    for (const [path, method] of [
      ['/api/sync/pull', 'GET'],
      ['/api/sync/push', 'POST'],
      ['/api/sync/stats', 'GET'],
      ['/api/roblox/games', 'GET'],
      ['/api/integrations', 'GET'],
      ['/api/github/overview', 'GET'],
      ['/api/prices/crypto', 'GET'],
    ] as const) {
      const r = await call(prodEnv(), path, { method, body: method === 'POST' ? '{}' : undefined });
      expect(r.status, `${method} ${path}`).toBe(401);
    }
  });

  it('ignores DEV_AUTH_BYPASS in production', async () => {
    const r = await call(prodEnv({ DEV_AUTH_BYPASS: 'true' }), '/api/sync/pull');
    expect(r.status).toBe(401);
  });

  it('only honours the dev bypass on localhost', async () => {
    expect((await call(devEnv(), '/api/sync/stats')).status).toBe(200);
    expect((await call(devEnv(), '/api/sync/stats', { host: 'https://zona.example.workers.dev' })).status).toBe(401);
  });

  it('rejects forged or malformed session cookies', async () => {
    const r = await call(prodEnv(), '/api/sync/pull', { headers: { cookie: `__Host-zona_session=${'a'.repeat(43)}` } });
    expect(r.status).toBe(401);
  });

  it('reports setup state without exposing secrets', async () => {
    const r = await call(prodEnv(), '/api/auth/session');
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain('x'.repeat(40));
    expect(r.body.authenticated).toBe(false);
  });

  it('refuses passkey registration without the setup token when no passkey exists', async () => {
    const r = await call(prodEnv(), '/api/auth/register/options', { method: 'POST', body: JSON.stringify({ setupToken: 'wrong' }), headers: { 'content-type': 'application/json' } });
    expect(r.status).toBe(403);
  });

  it('issues registration options only with the correct setup token', async () => {
    const r = await call(prodEnv(), '/api/auth/register/options', { method: 'POST', body: JSON.stringify({ setupToken: 'x'.repeat(40) }), headers: { 'content-type': 'application/json' } });
    expect(r.status).toBe(200);
    expect(typeof r.body.challengeId).toBe('string');
  });

  it('refuses passkey verification without a setup token, link code or session', async () => {
    const r = await call(prodEnv(), '/api/auth/register/verify', { method: 'POST', body: JSON.stringify({ challengeId: 'x', response: {} }), headers: { 'content-type': 'application/json' } });
    expect(r.status).toBe(403);
  });

  it('requires a session to mint device link codes', async () => {
    const r = await call(prodEnv(), '/api/auth/link-code', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
    expect(r.status).toBe(401);
  });

  it('refuses registration entirely when SETUP_TOKEN is not configured', async () => {
    const r = await call(prodEnv({ SETUP_TOKEN: undefined }), '/api/auth/register/options', { method: 'POST', body: JSON.stringify({ setupToken: 'x'.repeat(40) }), headers: { 'content-type': 'application/json' } });
    expect(r.status).toBe(403);
  });
});

describe('setup token lifecycle', () => {
  it('stops accepting the setup token once a passkey exists', async () => {
    const env = prodEnv();
    await env.DB.prepare("INSERT INTO credentials (id, public_key, counter, transports, device_name, created_at) VALUES ('cred-test', 'pk', 0, '[]', 'Test', 0)").run();
    try {
      const r = await call(env, '/api/auth/register/options', { method: 'POST', body: JSON.stringify({ setupToken: 'x'.repeat(40) }), headers: { 'content-type': 'application/json' } });
      expect(r.status).toBe(403);
      const s = await call(env, '/api/auth/session');
      expect(s.body.setupRequired).toBe(false);
    } finally {
      await env.DB.prepare("DELETE FROM credentials WHERE id = 'cred-test'").run();
    }
  });
});

describe('CSRF and CORS', () => {
  it('rejects state-changing requests without the custom header', async () => {
    const r = await call(devEnv(), '/api/sync/push', { method: 'POST', body: '{}', headers: { 'x-zona-request': '0' } });
    expect(r.status).toBe(403);
  });
  it('rejects cross-origin requests', async () => {
    const r = await call(devEnv(), '/api/sync/push', { method: 'POST', body: JSON.stringify({ deviceId: 'd', ops: [] }), headers: { origin: 'https://evil.example' } });
    expect(r.status).toBe(403);
  });
  it('refuses CORS pre-flights', async () => {
    const r = await call(devEnv(), '/api/sync/push', { method: 'OPTIONS' });
    expect(r.status).toBe(403);
  });
  it('marks API responses as private and uncacheable', async () => {
    const r = await call(devEnv(), '/api/sync/stats');
    expect(r.headers.get('cache-control')).toMatch(/no-store/);
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('sync protocol', () => {
  const push = (ops: unknown[], env = devEnv()) => call(env, '/api/sync/push', { method: 'POST', body: JSON.stringify({ deviceId: 'test-device', ops }), headers: { 'content-type': 'application/json' } });

  it('creates, updates with version check, and pulls by cursor', async () => {
    const created = await push([{ opId: 'op-1', id: 'task-1', collection: 'tasks', baseVersion: 0, data: { title: 'Write tests' } }]);
    expect(created.status).toBe(200);
    const r1 = (created.body.results as { status: string; version: number }[])[0]!;
    expect(r1.status).toBe('ok');
    expect(r1.version).toBe(1);

    const updated = await push([{ opId: 'op-2', id: 'task-1', collection: 'tasks', baseVersion: 1, data: { title: 'Write more tests' } }]);
    expect((updated.body.results as { version: number }[])[0]!.version).toBe(2);

    const pulled = await call(devEnv(), '/api/sync/pull?since=0');
    const rec = (pulled.body.records as { id: string; data: { title: string }; version: number }[]).find((r) => r.id === 'task-1')!;
    expect(rec.data.title).toBe('Write more tests');
    expect(rec.version).toBe(2);
  });

  it('detects conflicts from stale versions instead of overwriting', async () => {
    const r = await push([{ opId: 'op-3', id: 'task-1', collection: 'tasks', baseVersion: 1, data: { title: 'Stale edit' } }]);
    const res = (r.body.results as { status: string; server: { data: { title: string } } }[])[0]!;
    expect(res.status).toBe('conflict');
    expect(res.server.data.title).toBe('Write more tests');
  });

  it('is idempotent: replaying an op returns the original result without a second write', async () => {
    const before = await call(devEnv(), '/api/sync/stats');
    const replay = await push([{ opId: 'op-2', id: 'task-1', collection: 'tasks', baseVersion: 1, data: { title: 'Write more tests' } }]);
    expect((replay.body.results as { status: string; version: number }[])[0]).toMatchObject({ status: 'ok', version: 2 });
    const after = await call(devEnv(), '/api/sync/stats');
    expect(after.body.cursor).toBe(before.body.cursor);
  });

  it('deletes with tombstones that sync to other devices', async () => {
    const del = await push([{ opId: 'op-4', id: 'task-1', collection: 'tasks', baseVersion: 2, data: null }]);
    expect((del.body.results as { status: string }[])[0]!.status).toBe('ok');
    const pulled = await call(devEnv(), '/api/sync/pull?since=0');
    const rec = (pulled.body.records as { id: string; deleted: boolean; data: unknown }[]).find((r) => r.id === 'task-1')!;
    expect(rec.deleted).toBe(true);
    expect(rec.data).toBeNull();
  });

  it('rejects unknown collections, bad ids and oversized records', async () => {
    const r = await push([
      { opId: 'op-5', id: 'x', collection: 'not_a_collection', baseVersion: 0, data: {} },
      { opId: 'op-6', id: '../../etc', collection: 'tasks', baseVersion: 0, data: {} },
      { opId: 'op-7', id: 'big', collection: 'notes', baseVersion: 0, data: { body: 'x'.repeat(600_000) } },
    ]);
    const statuses = (r.body.results as { status: string }[]).map((x) => x.status);
    expect(statuses).toEqual(['rejected', 'rejected', 'rejected']);
  });

  it('rejects malformed bodies and too many ops', async () => {
    expect((await call(devEnv(), '/api/sync/push', { method: 'POST', body: 'not json', headers: { 'content-type': 'application/json' } })).status).toBe(400);
    const many = Array.from({ length: 1000 }, (_, i) => ({ opId: `m${i}`, id: `m${i}`, collection: 'tasks', baseVersion: 0, data: {} }));
    expect((await push(many)).status).toBe(413);
  });
});

describe('stock quotes proxy', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('requires a session and a configured key', async () => {
    expect((await call(prodEnv({ FINNHUB_API_KEY: 'k' }), '/api/prices/stocks?symbols=AAPL')).status).toBe(401);
    const r = await call(devEnv(), '/api/prices/stocks?symbols=AAPL');
    expect(r.status).toBe(412);
    expect(r.body.error).toBe('not_configured');
  });

  it('keeps the key server-side, validates symbols and maps quotes', async () => {
    const seen: { url: string; token: string | null }[] = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith('https://finnhub.io/')) return realFetch(input, init);
      seen.push({ url, token: new Headers(init?.headers).get('X-Finnhub-Token') });
      const sym = new URL(url).searchParams.get('symbol');
      const body = sym === 'AAPL' ? { c: 231.5, dp: 0.52, t: 1_800_000_000 } : { c: 0, dp: null, t: 0 };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const r = await call(devEnv({ FINNHUB_API_KEY: 'secret-key' }), '/api/prices/stocks?symbols=aapl,ZZZZ,<bad>,AAPL');
    expect(r.status).toBe(200);
    const quotes = r.body.quotes as Record<string, unknown>;
    expect(quotes.AAPL).toMatchObject({ price: 231.5, changePct24h: 0.52, source: 'Finnhub' });
    expect(quotes.ZZZZ).toBeNull();
    expect(Object.keys(quotes).sort()).toEqual(['AAPL', 'ZZZZ']);
    expect(seen.every((s) => s.token === 'secret-key' && !s.url.includes('secret-key'))).toBe(true);
    expect(JSON.stringify(r.body)).not.toContain('secret-key');
  });

  it('reports upstream rate limiting as 429', async () => {
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input instanceof Request ? input.url : input).startsWith('https://finnhub.io/') ? new Response('{}', { status: 429 }) : realFetch(input, init),
    );
    expect((await call(devEnv({ FINNHUB_API_KEY: 'k' }), '/api/prices/stocks?symbols=AAPL')).status).toBe(429);
  });
});
