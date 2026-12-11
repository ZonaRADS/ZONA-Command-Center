import { SYNC_LIMITS } from '../shared/protocol';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  ENVIRONMENT?: string;
  DEV_AUTH_BYPASS?: string;
  SETUP_TOKEN?: string;
  RP_ID?: string;
  APP_ORIGIN?: string;
  ROBLOX_OPEN_CLOUD_KEY?: string;
  GITHUB_TOKEN?: string;
  GITHUB_REPOS?: string;
  COINGECKO_DEMO_KEY?: string;
  FINNHUB_API_KEY?: string;
  ROBLOX_RAW_RETENTION_DAYS?: string;
  ROBLOX_HOURLY_RETENTION_DAYS?: string;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

const API_HEADERS: Record<string, string> = {
  'content-type': 'application/json; charset=utf-8',
  // Private responses must never be stored by browsers, proxies or the service worker.
  'cache-control': 'no-store, private',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cross-origin-resource-policy': 'same-origin',
};

export function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...API_HEADERS, ...extraHeaders } });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    return json({ error: err.code, message: err.message }, err.status);
  }
  // Never echo internal error details (they may include user data) — log a generic marker only.
  console.error('unhandled_error', err instanceof Error ? err.name : typeof err);
  return json({ error: 'internal_error', message: 'Unexpected server error' }, 500);
}

/** Reads and parses a JSON body while enforcing a hard byte limit (bounded request sizes). */
export async function readJson<T>(request: Request, maxBytes: number = SYNC_LIMITS.maxBodyBytes): Promise<T> {
  const type = request.headers.get('content-type') ?? '';
  if (!type.toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'unsupported_media_type', 'Expected application/json');
  }
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new HttpError(413, 'payload_too_large');
  if (!request.body) throw new HttpError(400, 'empty_body');

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, 'payload_too_large');
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    buf.set(c, offset);
    offset += c.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(buf)) as T;
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
}

export function clientIp(request: Request): string {
  return request.headers.get('cf-connecting-ip') ?? 'local';
}

export function isDevelopment(env: Env): boolean {
  return env.ENVIRONMENT === 'development';
}

/** Constant-time string comparison for secrets. */
export function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  const len = Math.max(ab.length, bb.length);
  for (let i = 0; i < len; i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomToken(bytes = 32): string {
  const arr = crypto.getRandomValues(new Uint8Array(bytes));
  let bin = '';
  for (const b of arr) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Fixed-window rate limiter persisted in D1 so limits hold across isolates.
 * Returns false when the caller is over the limit.
 */
export async function rateLimit(env: Env, key: string, limit: number, windowMs: number): Promise<boolean> {
  const now = Date.now();
  const windowStart = now - (now % windowMs);
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.count + 1 ELSE 1 END,
       window_start = excluded.window_start
     RETURNING count`,
  )
    .bind(key, windowStart)
    .first<{ count: number }>();
  return (row?.count ?? 0) <= limit;
}

export async function kvGet(env: Env, key: string): Promise<string | null> {
  const row = await env.DB.prepare('SELECT value FROM kv WHERE key = ?1').bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function kvSet(env: Env, key: string, value: string): Promise<void> {
  await env.DB.prepare('INSERT INTO kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, value)
    .run();
}

export async function setIntegrationStatus(env: Env, id: string, state: string, error: string | null): Promise<void> {
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO integration_status (id, state, last_ok_at, last_error, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(id) DO UPDATE SET state = excluded.state,
       last_ok_at = COALESCE(excluded.last_ok_at, integration_status.last_ok_at),
       last_error = excluded.last_error, updated_at = excluded.updated_at`,
  )
    .bind(id, state, state === 'working' ? now : null, error, now)
    .run();
}
