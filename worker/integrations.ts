/**
 * Optional, read-only external integrations. Every credential is a Worker secret
 * (never stored in D1, never sent to the browser). Responses are cached in D1 `kv`
 * to bound subrequests and stay inside free quotas.
 */
import type { IntegrationStatus } from '../shared/protocol';
import { type Env, HttpError, json, kvGet, kvSet, rateLimit, setIntegrationStatus } from './http';

const UA = 'ZONA-Personal-Command-Center/1.0';

async function cached<T>(env: Env, key: string, ttlMs: number, load: () => Promise<T>): Promise<{ data: T; cachedAt: number }> {
  const raw = await kvGet(env, `cache:${key}`);
  if (raw) {
    const parsed = JSON.parse(raw) as { at: number; data: T };
    if (Date.now() - parsed.at < ttlMs) return { data: parsed.data, cachedAt: parsed.at };
  }
  const data = await load();
  const at = Date.now();
  await kvSet(env, `cache:${key}`, JSON.stringify({ at, data }));
  return { data, cachedAt: at };
}

// ── GitHub (read-only, fine-grained token with Metadata/Contents/Issues/PRs/Actions read) ──

interface GhRepo {
  full_name: string;
  name: string;
  private: boolean;
  html_url: string;
  description: string | null;
  pushed_at: string;
  open_issues_count: number;
  stargazers_count: number;
  language: string | null;
  default_branch: string;
}

async function gh<T>(env: Env, path: string): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': UA,
    },
  }).catch(() => null);
  if (!res) throw new HttpError(502, 'upstream_unavailable');
  if (res.status === 401 || res.status === 403) {
    await setIntegrationStatus(env, 'github', res.headers.get('x-ratelimit-remaining') === '0' ? 'rate_limited' : 'auth_failed', `HTTP ${res.status}`);
    throw new HttpError(502, 'upstream_auth_failed');
  }
  if (!res.ok) throw new HttpError(502, 'upstream_error');
  return (await res.json()) as T;
}

async function githubOverview(env: Env) {
  const repos = await gh<GhRepo[]>(env, '/user/repos?sort=pushed&per_page=20&affiliation=owner');
  const wanted = (env.GITHUB_REPOS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const focus = (wanted.length ? repos.filter((r) => wanted.includes(r.full_name.toLowerCase())) : repos).slice(0, 6);
  const details = await Promise.all(
    focus.map(async (r) => {
      const [commits, pulls, runs, releases] = await Promise.all([
        gh<{ sha: string; html_url: string; commit: { message: string; author: { date: string } } }[]>(env, `/repos/${r.full_name}/commits?per_page=5`).catch(() => []),
        gh<{ number: number; title: string; html_url: string; draft: boolean }[]>(env, `/repos/${r.full_name}/pulls?state=open&per_page=5`).catch(() => []),
        gh<{ workflow_runs?: { name: string; conclusion: string | null; status: string; html_url: string; created_at: string }[] }>(
          env,
          `/repos/${r.full_name}/actions/runs?per_page=1`,
        ).catch(() => ({ workflow_runs: [] })),
        gh<{ tag_name: string; name: string; published_at: string; html_url: string }[]>(env, `/repos/${r.full_name}/releases?per_page=1`).catch(() => []),
      ]);
      return {
        fullName: r.full_name,
        url: r.html_url,
        description: r.description,
        private: r.private,
        language: r.language,
        pushedAt: r.pushed_at,
        openIssues: r.open_issues_count,
        stars: r.stargazers_count,
        commits: commits.map((c) => ({ sha: c.sha.slice(0, 7), url: c.html_url, message: c.commit.message.split('\n')[0]?.slice(0, 140), date: c.commit.author.date })),
        pulls: pulls.map((p) => ({ number: p.number, title: p.title.slice(0, 140), url: p.html_url, draft: p.draft })),
        latestRun: runs.workflow_runs?.[0]
          ? { name: runs.workflow_runs[0].name, status: runs.workflow_runs[0].status, conclusion: runs.workflow_runs[0].conclusion, url: runs.workflow_runs[0].html_url, at: runs.workflow_runs[0].created_at }
          : null,
        latestRelease: releases[0] ? { tag: releases[0].tag_name, name: releases[0].name, at: releases[0].published_at, url: releases[0].html_url } : null,
      };
    }),
  );
  await setIntegrationStatus(env, 'github', 'working', null);
  return { repos: repos.map((r) => ({ fullName: r.full_name, url: r.html_url, pushedAt: r.pushed_at, private: r.private })), details };
}

// ── Crypto prices (CoinGecko public API; optional demo key) ──

const COIN_ID = /^[a-z0-9-]{1,64}$/;

async function coinPrices(env: Env, ids: string[]) {
  const headers: Record<string, string> = { accept: 'application/json', 'user-agent': UA };
  if (env.COINGECKO_DEMO_KEY) headers['x-cg-demo-api-key'] = env.COINGECKO_DEMO_KEY;
  const res = await fetch(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=usd&include_last_updated_at=true&include_24hr_change=true`,
    { headers },
  ).catch(() => null);
  if (!res) {
    await setIntegrationStatus(env, 'coingecko', 'unavailable', 'network error');
    throw new HttpError(502, 'upstream_unavailable');
  }
  if (res.status === 429) {
    await setIntegrationStatus(env, 'coingecko', 'rate_limited', 'HTTP 429');
    throw new HttpError(429, 'upstream_rate_limited');
  }
  if (!res.ok) {
    await setIntegrationStatus(env, 'coingecko', 'unavailable', `HTTP ${res.status}`);
    throw new HttpError(502, 'upstream_error');
  }
  await setIntegrationStatus(env, 'coingecko', 'working', null);
  return (await res.json()) as Record<string, { usd?: number; last_updated_at?: number; usd_24h_change?: number }>;
}

// ── Stock quotes (Finnhub free tier; key stays on the server) ──

const STOCK_SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/;
export const MAX_STOCK_SYMBOLS = 8;

interface FinnhubQuote {
  c?: number;
  dp?: number | null;
  t?: number;
}

async function stockQuotes(env: Env, symbols: string[]) {
  const quotes: Record<string, { symbol: string; price: number; changePct24h: number | null; at: number; source: string } | null> = {};
  let limited = false;
  let failed = 0;
  await Promise.all(
    symbols.map(async (symbol) => {
      const res = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}`, {
        headers: { accept: 'application/json', 'user-agent': UA, 'X-Finnhub-Token': env.FINNHUB_API_KEY! },
      }).catch(() => null);
      if (!res || !res.ok) {
        if (res?.status === 429) limited = true;
        failed++;
        quotes[symbol] = null;
        return;
      }
      const q = (await res.json().catch(() => null)) as FinnhubQuote | null;
      // Finnhub answers zeros for unknown symbols.
      quotes[symbol] = q && typeof q.c === 'number' && q.c > 0 && q.t ? { symbol, price: q.c, changePct24h: typeof q.dp === 'number' ? q.dp : null, at: q.t * 1000, source: 'Finnhub' } : null;
    }),
  );
  if (limited) {
    await setIntegrationStatus(env, 'finnhub', 'rate_limited', 'HTTP 429');
    throw new HttpError(429, 'upstream_rate_limited');
  }
  if (failed === symbols.length) {
    await setIntegrationStatus(env, 'finnhub', 'unavailable', 'all requests failed');
    throw new HttpError(502, 'upstream_unavailable');
  }
  return quotes;
}

export async function handleIntegrations(env: Env, request: Request, path: string): Promise<Response> {
  const url = new URL(request.url);

  if (path === '/api/integrations' && request.method === 'GET') {
    const rows = await env.DB.prepare('SELECT id, state, last_ok_at, last_error, updated_at FROM integration_status').all<{
      id: string;
      state: string;
      last_ok_at: number | null;
      last_error: string | null;
      updated_at: number;
    }>();
    const byId = new Map(rows.results.map((r) => [r.id, r]));
    const tracked = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM records WHERE collection = 'robloxGames' AND deleted = 0",
    ).first<{ n: number }>();
    const now = Date.now();
    const status = (id: string, name: string, configured: boolean, staleAfterMs: number, detail?: string): IntegrationStatus => {
      const row = byId.get(id);
      if (!configured) return { id, name, state: 'not_configured', lastOkAt: row?.last_ok_at ?? null, lastError: null, detail };
      if (!row) return { id, name, state: 'connected', lastOkAt: null, lastError: null, detail };
      let state = row.state as IntegrationStatus['state'];
      if (state === 'working' && row.last_ok_at && now - row.last_ok_at > staleAfterMs) state = 'stale';
      return { id, name, state, lastOkAt: row.last_ok_at, lastError: row.last_error, detail };
    };
    return json({
      integrations: [
        status('roblox_public', 'Roblox public stats', (tracked?.n ?? 0) > 0, 30 * 60_000, 'Cron collector, no credentials required'),
        status('roblox_open_cloud', 'Roblox Open Cloud analytics', !!env.ROBLOX_OPEN_CLOUD_KEY, 7 * 86400_000, 'Secret: ROBLOX_OPEN_CLOUD_KEY'),
        status('github', 'GitHub (read-only)', !!env.GITHUB_TOKEN, 86400_000, 'Secret: GITHUB_TOKEN'),
        status('coingecko', 'CoinGecko crypto prices', true, 86400_000, 'Public API, optional COINGECKO_DEMO_KEY'),
        status('finnhub', 'Finnhub stock quotes', !!env.FINNHUB_API_KEY, 86400_000, 'Secret: FINNHUB_API_KEY (free key from finnhub.io)'),
      ],
    });
  }

  if (path === '/api/github/overview' && request.method === 'GET') {
    if (!env.GITHUB_TOKEN) throw new HttpError(412, 'not_configured', 'GITHUB_TOKEN is not set');
    const force = url.searchParams.get('refresh') === '1';
    if (force && !(await rateLimit(env, 'github_refresh', 6, 3600_000))) throw new HttpError(429, 'rate_limited');
    const result = await cached(env, 'github_overview', force ? 0 : 10 * 60_000, () => githubOverview(env));
    return json({ ...result.data, cachedAt: result.cachedAt });
  }

  if (path === '/api/prices/crypto' && request.method === 'GET') {
    const ids = (url.searchParams.get('ids') ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => COIN_ID.test(s))
      .slice(0, 25)
      .sort();
    if (ids.length === 0) return json({ prices: {}, cachedAt: Date.now(), source: 'CoinGecko' });
    const result = await cached(env, `coingecko:${ids.join(',')}`, 10 * 60_000, () => coinPrices(env, ids));
    return json({ prices: result.data, cachedAt: result.cachedAt, source: 'CoinGecko', delayed: true });
  }

  if (path === '/api/prices/stocks' && request.method === 'GET') {
    if (!env.FINNHUB_API_KEY) throw new HttpError(412, 'not_configured', 'FINNHUB_API_KEY is not set');
    const symbols = [...new Set((url.searchParams.get('symbols') ?? '').split(',').map((s) => s.trim().toUpperCase()).filter((s) => STOCK_SYMBOL.test(s)))].slice(0, MAX_STOCK_SYMBOLS);
    if (symbols.length === 0) return json({ quotes: {}, at: Date.now(), source: 'Finnhub' });
    const quotes = await stockQuotes(env, symbols);
    // This endpoint is polled; write status only when it changes or is over an hour old (D1 write budget).
    const prev = await env.DB.prepare("SELECT state, updated_at FROM integration_status WHERE id = 'finnhub'").first<{ state: string; updated_at: number }>();
    if (!prev || prev.state !== 'working' || Date.now() - prev.updated_at > 3600_000) await setIntegrationStatus(env, 'finnhub', 'working', null);
    return json({ quotes, at: Date.now(), source: 'Finnhub' });
  }

  throw new HttpError(404, 'not_found');
}
