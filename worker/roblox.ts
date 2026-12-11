/**
 * Roblox public statistics collector + query endpoints.
 *
 * Data sources (unauthenticated public web APIs, no cookies):
 *   - https://games.roblox.com/v1/games?universeIds=…          (name, playing, visits, favorites, creator, dates)
 *   - https://games.roblox.com/v1/games/votes?universeIds=…    (up/down votes)
 *   - https://thumbnails.roblox.com/v1/games/icons?universeIds=…
 *   - https://apis.roblox.com/universes/v1/places/{placeId}/universe   (place → universe)
 * Optional private analytics (owner's API key, server-side only):
 *   - POST https://apis.roblox.com/analytics-query-api/v1/universes/{id}/metrics
 *
 * "Peak" values are maxima of OUR samples (every ~5 min). They are observed peaks, not
 * Roblox's exact platform-recorded peaks, and the UI labels them that way.
 */
import type { RobloxGameStats, RobloxSeriesPoint } from '../shared/protocol';
import { type Env, HttpError, json, kvGet, kvSet, rateLimit, readJson, setIntegrationStatus } from './http';
import { serverUpsert } from './sync';

const UA = 'ZONA-Personal-Command-Center/1.0 (personal dashboard)';
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const MAX_TRACKED = 50; // keeps every query under D1's 100 bound-parameter limit
/** Daily D1 row-write budget reserved for the collector (free plan allows 100k/day total). */
const COLLECTOR_WRITE_BUDGET = 40_000;
const WRITES_PER_GAME_PER_RUN = 4;

interface GameApiItem {
  id: number;
  rootPlaceId?: number;
  name?: string;
  description?: string | null;
  creator?: { name?: string };
  playing?: number;
  visits?: number;
  maxPlayers?: number;
  created?: string;
  updated?: string;
  favoritedCount?: number;
}

async function fetchJson<T>(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<{ status: number; data: T | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      headers: { accept: 'application/json', 'user-agent': UA, ...(init.headers ?? {}) },
      signal: controller.signal,
    });
    if (!res.ok) return { status: res.status, data: null };
    return { status: res.status, data: (await res.json()) as T };
  } catch {
    return { status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

/** Bounded retry with exponential backoff for transient failures (5xx / network). Never retries 4xx. */
async function fetchWithRetry<T>(url: string, init: RequestInit = {}, attempts = 3): Promise<{ status: number; data: T | null }> {
  let last: { status: number; data: T | null } = { status: 0, data: null };
  for (let i = 0; i < attempts; i++) {
    last = await fetchJson<T>(url, init);
    if (last.data !== null || (last.status >= 400 && last.status < 500)) return last;
    await new Promise((r) => setTimeout(r, 300 * 2 ** i));
  }
  return last;
}

export function parseRobloxInput(input: string): { placeId?: number; universeId?: number } {
  const trimmed = input.trim();
  const gameUrl = trimmed.match(/roblox\.com\/games\/(\d{1,20})/i);
  if (gameUrl) return { placeId: Number(gameUrl[1]) };
  const universe = trimmed.match(/^u(?:niverse)?[:\s]*(\d{1,20})$/i);
  if (universe) return { universeId: Number(universe[1]) };
  if (/^\d{1,20}$/.test(trimmed)) return { placeId: Number(trimmed) };
  return {};
}

async function resolveUniverse(placeId: number): Promise<number | null> {
  const res = await fetchWithRetry<{ universeId?: number }>(`https://apis.roblox.com/universes/v1/places/${placeId}/universe`);
  return typeof res.data?.universeId === 'number' ? res.data.universeId : null;
}

async function fetchGames(ids: number[]): Promise<{ status: number; items: GameApiItem[] }> {
  const res = await fetchWithRetry<{ data?: GameApiItem[] }>(`https://games.roblox.com/v1/games?universeIds=${ids.join(',')}`);
  return { status: res.status, items: Array.isArray(res.data?.data) ? res.data!.data! : [] };
}

async function fetchVotes(ids: number[]): Promise<Map<number, { up: number; down: number }>> {
  const res = await fetchWithRetry<{ data?: { id: number; upVotes: number; downVotes: number }[] }>(
    `https://games.roblox.com/v1/games/votes?universeIds=${ids.join(',')}`,
  );
  const map = new Map<number, { up: number; down: number }>();
  for (const v of res.data?.data ?? []) map.set(v.id, { up: v.upVotes, down: v.downVotes });
  return map;
}

async function fetchIcons(ids: number[]): Promise<Map<number, string>> {
  const res = await fetchWithRetry<{ data?: { targetId: number; imageUrl?: string; state?: string }[] }>(
    `https://thumbnails.roblox.com/v1/games/icons?universeIds=${ids.join(',')}&size=150x150&format=Png&isCircular=false`,
  );
  const map = new Map<number, string>();
  for (const t of res.data?.data ?? []) {
    if (t.imageUrl && t.state === 'Completed' && /^https:\/\/[a-z0-9.-]+\.rbxcdn\.com\//i.test(t.imageUrl)) map.set(t.targetId, t.imageUrl);
  }
  return map;
}

/** Universe ids the owner registered (synced `robloxGames` records with tracking enabled). */
export async function trackedUniverseIds(env: Env): Promise<number[]> {
  const rows = await env.DB.prepare(
    `SELECT DISTINCT CAST(json_extract(data, '$.universeId') AS INTEGER) AS uid FROM records
     WHERE collection = 'robloxGames' AND deleted = 0
       AND COALESCE(json_extract(data, '$.tracking'), 1) != 0
       AND json_extract(data, '$.universeId') IS NOT NULL
     LIMIT ${MAX_TRACKED}`,
  ).all<{ uid: number }>();
  return rows.results.map((r) => r.uid).filter((n) => Number.isSafeInteger(n) && n > 0);
}

/** Effective interval scales up automatically so the collector stays inside its write budget. */
export function effectiveIntervalMinutes(configured: number, games: number): number {
  if (games <= 0) return configured;
  const maxRunsPerDay = COLLECTOR_WRITE_BUDGET / (games * WRITES_PER_GAME_PER_RUN);
  const minInterval = Math.ceil(1440 / maxRunsPerDay / 5) * 5;
  return Math.max(configured, minInterval, 5);
}

export interface CollectResult {
  polled: number;
  ok: number;
  skipped: boolean;
  error?: string;
}

/**
 * One collection pass. Called by the cron trigger (every 5 minutes) and by manual refresh.
 * Uses at most ~6 subrequests and ~4 D1 queries regardless of game count (≤50 games).
 */
export async function collect(env: Env, opts: { force?: boolean } = {}): Promise<CollectResult> {
  const now = Date.now();
  const ids = await trackedUniverseIds(env);
  if (ids.length === 0) return { polled: 0, ok: 0, skipped: true };

  const configured = Number((await kvGet(env, 'roblox_interval_min')) ?? '5') || 5;
  const interval = effectiveIntervalMinutes(configured, ids.length);
  const last = Number((await kvGet(env, 'roblox_last_run')) ?? '0');
  if (!opts.force && now - last < interval * 60_000 - 30_000) return { polled: 0, ok: 0, skipped: true };

  // Respect per-game backoff after failures.
  const state = await env.DB.prepare(
    `SELECT universe_id, next_poll_at, consecutive_failures, record_peak, icon_url FROM roblox_games WHERE universe_id IN (${ids.map(() => '?').join(',')})`,
  )
    .bind(...ids)
    .all<{ universe_id: number; next_poll_at: number; consecutive_failures: number; record_peak: number; icon_url: string | null }>();
  const stateById = new Map(state.results.map((s) => [s.universe_id, s]));
  const due = ids.filter((id) => opts.force || (stateById.get(id)?.next_poll_at ?? 0) <= now);
  if (due.length === 0) return { polled: 0, ok: 0, skipped: true };

  await kvSet(env, 'roblox_last_run', String(now));
  const [games, votes] = await Promise.all([fetchGames(due), fetchVotes(due)]);
  const needIcons = due.filter((id) => !stateById.get(id)?.icon_url);
  const icons = needIcons.length > 0 ? await fetchIcons(needIcons) : new Map<number, string>();

  if (games.status === 429) {
    await setIntegrationStatus(env, 'roblox_public', 'rate_limited', 'HTTP 429 from games API');
  } else if (games.items.length === 0) {
    await setIntegrationStatus(env, 'roblox_public', 'unavailable', `games API returned ${games.status || 'network error'}`);
  } else {
    await setIntegrationStatus(env, 'roblox_public', 'working', null);
  }

  const byId = new Map(games.items.map((g) => [g.id, g]));
  const hour = now - (now % HOUR);
  const day = new Date(now).toISOString().slice(0, 10);
  const stmts: D1PreparedStatement[] = [];
  const newRecords: { id: number; name: string; peak: number; previous: number }[] = [];

  for (const id of due) {
    const g = byId.get(id);
    const prev = stateById.get(id);
    if (!g || typeof g.playing !== 'number') {
      const failures = (prev?.consecutive_failures ?? 0) + 1;
      const backoff = Math.min(6 * HOUR, 5 * 60_000 * 2 ** Math.min(failures, 7));
      stmts.push(
        env.DB.prepare(
          `INSERT INTO roblox_games (universe_id, last_polled_at, last_error, consecutive_failures, next_poll_at) VALUES (?1, ?2, ?3, ?4, ?5)
           ON CONFLICT(universe_id) DO UPDATE SET last_polled_at = ?2, last_error = ?3, consecutive_failures = ?4, next_poll_at = ?5`,
        ).bind(id, now, games.status === 429 ? 'rate_limited' : 'no_data', failures, now + backoff),
      );
      continue;
    }
    const v = votes.get(id);
    const playing = Math.max(0, Math.floor(g.playing));
    const visits = typeof g.visits === 'number' ? g.visits : null;
    const favorites = typeof g.favoritedCount === 'number' ? g.favoritedCount : null;
    const previousPeak = prev?.record_peak ?? 0;
    const isRecord = playing > previousPeak;
    if (isRecord && previousPeak > 0) newRecords.push({ id, name: g.name ?? `Universe ${id}`, peak: playing, previous: previousPeak });

    stmts.push(
      env.DB.prepare(
        `INSERT INTO roblox_games (universe_id, place_id, name, creator_name, icon_url, description, created, updated, max_players,
            playing, visits, favorites, up_votes, down_votes, last_polled_at, last_ok_at, last_error, consecutive_failures, next_poll_at, record_peak, record_peak_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?15, NULL, 0, 0, ?10, ?15)
         ON CONFLICT(universe_id) DO UPDATE SET place_id = ?2, name = ?3, creator_name = ?4, icon_url = COALESCE(?5, roblox_games.icon_url),
            description = ?6, created = ?7, updated = ?8, max_players = ?9, playing = ?10, visits = ?11, favorites = ?12,
            up_votes = ?13, down_votes = ?14, last_polled_at = ?15, last_ok_at = ?15, last_error = NULL, consecutive_failures = 0, next_poll_at = 0,
            record_peak = MAX(roblox_games.record_peak, ?10),
            record_peak_at = CASE WHEN ?10 > roblox_games.record_peak THEN ?15 ELSE roblox_games.record_peak_at END`,
      ).bind(
        id,
        g.rootPlaceId ?? null,
        (g.name ?? '').slice(0, 200),
        (g.creator?.name ?? '').slice(0, 100),
        icons.get(id) ?? null,
        (g.description ?? '').slice(0, 1000),
        g.created ?? null,
        g.updated ?? null,
        g.maxPlayers ?? null,
        playing,
        visits,
        favorites,
        v?.up ?? null,
        v?.down ?? null,
        now,
      ),
      env.DB.prepare('INSERT OR REPLACE INTO roblox_obs (universe_id, ts, playing, visits, favorites) VALUES (?1, ?2, ?3, ?4, ?5)').bind(
        id,
        now,
        playing,
        visits,
        favorites,
      ),
      env.DB.prepare(
        `INSERT INTO roblox_hourly (universe_id, hour, samples, playing_sum, playing_max, visits_last) VALUES (?1, ?2, 1, ?3, ?3, ?4)
         ON CONFLICT(universe_id, hour) DO UPDATE SET samples = samples + 1, playing_sum = playing_sum + ?3,
           playing_max = MAX(playing_max, ?3), visits_last = COALESCE(?4, visits_last)`,
      ).bind(id, hour, playing, visits),
      env.DB.prepare(
        `INSERT INTO roblox_daily (universe_id, day, samples, playing_sum, playing_max, visits_last, favorites_last) VALUES (?1, ?2, 1, ?3, ?3, ?4, ?5)
         ON CONFLICT(universe_id, day) DO UPDATE SET samples = samples + 1, playing_sum = playing_sum + ?3,
           playing_max = MAX(playing_max, ?3), visits_last = COALESCE(?4, visits_last), favorites_last = COALESCE(?5, favorites_last)`,
      ).bind(id, day, playing, visits, favorites),
    );
  }
  if (stmts.length > 0) await env.DB.batch(stmts);

  for (const r of newRecords) {
    await serverUpsert(env, `alert-roblox-record-${r.id}-${day}`, 'alerts', {
      kind: 'roblox_record',
      severity: 'positive',
      title: `${r.name} hit a new observed player record`,
      body: `${r.peak.toLocaleString('en-US')} concurrent players observed (previous observed record ${r.previous.toLocaleString('en-US')}).`,
      universeId: r.id,
      createdAt: now,
      source: 'collector',
    });
  }

  return { polled: due.length, ok: games.items.length, skipped: false };
}

/** Hourly housekeeping: retention policies keep the database bounded. */
export async function housekeeping(env: Env): Promise<void> {
  const now = Date.now();
  const rawDays = Math.max(2, Number(env.ROBLOX_RAW_RETENTION_DAYS ?? '14') || 14);
  const hourlyDays = Math.max(14, Number(env.ROBLOX_HOURLY_RETENTION_DAYS ?? '120') || 120);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM roblox_obs WHERE ts < ?1').bind(now - rawDays * DAY),
    env.DB.prepare('DELETE FROM roblox_hourly WHERE hour < ?1').bind(now - hourlyDays * DAY),
    env.DB.prepare('DELETE FROM op_log WHERE created_at < ?1').bind(now - 30 * DAY),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?1').bind(now),
    env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?1').bind(now - DAY),
    env.DB.prepare('DELETE FROM auth_challenges WHERE expires_at < ?1').bind(now),
  ]);
}

interface GameRow {
  universe_id: number;
  place_id: number | null;
  name: string | null;
  creator_name: string | null;
  icon_url: string | null;
  description: string | null;
  created: string | null;
  updated: string | null;
  max_players: number | null;
  playing: number | null;
  visits: number | null;
  favorites: number | null;
  up_votes: number | null;
  down_votes: number | null;
  last_polled_at: number | null;
  last_ok_at: number | null;
  last_error: string | null;
  record_peak: number;
  record_peak_at: number | null;
}

async function summary(env: Env, tzOffsetMinutes: number): Promise<RobloxGameStats[]> {
  const ids = await trackedUniverseIds(env);
  if (ids.length === 0) return [];
  const now = Date.now();
  // Start of "today" in the owner's timezone (client passes Date#getTimezoneOffset()).
  const localNow = now - tzOffsetMinutes * 60_000;
  const startToday = localNow - (localNow % DAY) + tzOffsetMinutes * 60_000;
  const ph = ids.map(() => '?').join(',');
  const [games, today, week, month, visitsAgo] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM roblox_games WHERE universe_id IN (${ph})`).bind(...ids),
    env.DB.prepare(
      `SELECT universe_id, MAX(playing) AS peak, AVG(playing) AS avg FROM roblox_obs WHERE universe_id IN (${ph}) AND ts >= ? GROUP BY universe_id`,
    ).bind(...ids, startToday),
    env.DB.prepare(
      `SELECT universe_id, MAX(playing_max) AS peak, SUM(playing_sum) * 1.0 / SUM(samples) AS avg FROM roblox_hourly WHERE universe_id IN (${ph}) AND hour >= ? GROUP BY universe_id`,
    ).bind(...ids, now - 7 * DAY),
    env.DB.prepare(
      `SELECT universe_id, MAX(playing_max) AS peak FROM roblox_daily WHERE universe_id IN (${ph}) AND day >= ? GROUP BY universe_id`,
    ).bind(...ids, new Date(now - 30 * DAY).toISOString().slice(0, 10)),
    env.DB.prepare(
      `SELECT o.universe_id, o.visits FROM roblox_obs o JOIN (
         SELECT universe_id, MIN(ts) AS ts FROM roblox_obs WHERE universe_id IN (${ph}) AND ts >= ? GROUP BY universe_id
       ) f ON f.universe_id = o.universe_id AND f.ts = o.ts`,
    ).bind(...ids, now - DAY),
  ]);
  const map = <T extends { universe_id: number }>(r: D1Result | undefined) =>
    new Map(((r?.results ?? []) as T[]).map((x) => [x.universe_id, x]));
  const t = map<{ universe_id: number; peak: number; avg: number }>(today);
  const w = map<{ universe_id: number; peak: number; avg: number }>(week);
  const m = map<{ universe_id: number; peak: number }>(month);
  const va = map<{ universe_id: number; visits: number | null }>(visitsAgo);
  const g = map<GameRow>(games);
  return ids.map((id) => {
    const row = g.get(id);
    const visits = row?.visits ?? null;
    const ago = va.get(id)?.visits ?? null;
    return {
      universeId: id,
      placeId: row?.place_id ?? null,
      name: row?.name || `Universe ${id}`,
      creatorName: row?.creator_name ?? null,
      iconUrl: row?.icon_url ?? null,
      description: row?.description ?? null,
      createdAt: row?.created ?? null,
      updatedAt: row?.updated ?? null,
      maxPlayers: row?.max_players ?? null,
      playing: row?.playing ?? null,
      visits,
      favorites: row?.favorites ?? null,
      upVotes: row?.up_votes ?? null,
      downVotes: row?.down_votes ?? null,
      lastPolledAt: row?.last_polled_at ?? null,
      lastOkAt: row?.last_ok_at ?? null,
      lastError: row?.last_error ?? null,
      recordPeak: row?.record_peak ?? 0,
      recordPeakAt: row?.record_peak_at ?? null,
      peakToday: t.get(id)?.peak ?? null,
      peakWeek: w.get(id)?.peak ?? null,
      peakMonth: m.get(id)?.peak ?? null,
      avgToday: t.get(id)?.avg ?? null,
      avgWeek: w.get(id)?.avg ?? null,
      visitsDelta24h: visits !== null && ago !== null ? visits - ago : null,
    };
  });
}

async function history(env: Env, universeId: number, range: string): Promise<RobloxSeriesPoint[]> {
  const now = Date.now();
  if (range === '24h' || range === '3d') {
    const span = range === '24h' ? DAY : 3 * DAY;
    const rows = await env.DB.prepare('SELECT ts, playing, visits FROM roblox_obs WHERE universe_id = ?1 AND ts >= ?2 ORDER BY ts')
      .bind(universeId, now - span)
      .all<{ ts: number; playing: number; visits: number | null }>();
    return rows.results.map((r) => ({ t: r.ts, playing: r.playing, visits: r.visits ?? undefined }));
  }
  if (range === '7d' || range === '30d') {
    const span = range === '7d' ? 7 * DAY : 30 * DAY;
    const rows = await env.DB.prepare(
      'SELECT hour, playing_sum * 1.0 / samples AS avg, playing_max, visits_last FROM roblox_hourly WHERE universe_id = ?1 AND hour >= ?2 ORDER BY hour',
    )
      .bind(universeId, now - span)
      .all<{ hour: number; avg: number; playing_max: number; visits_last: number | null }>();
    return rows.results.map((r) => ({ t: r.hour, playing: Math.round(r.avg), max: r.playing_max, visits: r.visits_last ?? undefined }));
  }
  const days = range === '90d' ? 90 : range === '1y' ? 365 : 3650;
  const rows = await env.DB.prepare(
    'SELECT day, playing_sum * 1.0 / samples AS avg, playing_max, visits_last FROM roblox_daily WHERE universe_id = ?1 AND day >= ?2 ORDER BY day',
  )
    .bind(universeId, new Date(now - days * DAY).toISOString().slice(0, 10))
    .all<{ day: string; avg: number; playing_max: number; visits_last: number | null }>();
  return rows.results.map((r) => ({ t: Date.parse(`${r.day}T00:00:00Z`), playing: Math.round(r.avg), max: r.playing_max, visits: r.visits_last ?? undefined }));
}

const ANALYTICS_METRICS = new Set([
  'DailyActiveUsers',
  'MonthlyActiveUsers',
  'DailyRevenue',
  'PayingUsers',
  'PayingUsersCVR',
  'AverageRevenuePerPayingUser',
  'AverageRevenuePerUser',
  'ForwardD1Retention',
  'ForwardD7Retention',
  'ForwardD30Retention',
  'AverageSessionLengthMinutes',
  'AveragePlayTimeMinutesPerDAU',
  'Visits',
  'PeakConcurrentPlayers',
  'UniqueUsersWithPlaySessions',
]);

export async function handleRoblox(env: Env, request: Request, path: string): Promise<Response> {
  const url = new URL(request.url);

  if (path === '/api/roblox/resolve' && request.method === 'GET') {
    if (!(await rateLimit(env, 'roblox_resolve', 30, 60_000))) throw new HttpError(429, 'rate_limited');
    const q = (url.searchParams.get('q') ?? '').slice(0, 300);
    const parsed = parseRobloxInput(q);
    let universeId = parsed.universeId ?? null;
    const placeId = parsed.placeId ?? null;
    if (!universeId && placeId) universeId = await resolveUniverse(placeId);
    if (!universeId) throw new HttpError(404, 'not_found', 'Could not resolve that experience. Paste the full roblox.com/games/… URL.');
    const { items } = await fetchGames([universeId]);
    const g = items[0];
    if (!g) throw new HttpError(404, 'not_found', 'Experience not found');
    const icons = await fetchIcons([universeId]);
    return json({ universeId, placeId: g.rootPlaceId ?? placeId, name: g.name, creatorName: g.creator?.name ?? null, iconUrl: icons.get(universeId) ?? null, playing: g.playing ?? null });
  }

  if (path === '/api/roblox/summary' && request.method === 'GET') {
    const tz = Math.max(-840, Math.min(840, Number(url.searchParams.get('tzOffset') ?? '0') || 0));
    const interval = Number((await kvGet(env, 'roblox_interval_min')) ?? '5') || 5;
    const games = await summary(env, tz);
    return json({ games, intervalMinutes: interval, effectiveIntervalMinutes: effectiveIntervalMinutes(interval, games.length), serverTime: Date.now() });
  }

  if (path === '/api/roblox/history' && request.method === 'GET') {
    const id = Number(url.searchParams.get('universeId'));
    const range = url.searchParams.get('range') ?? '24h';
    if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, 'invalid_universe');
    if (!['24h', '3d', '7d', '30d', '90d', '1y', 'all'].includes(range)) throw new HttpError(400, 'invalid_range');
    return json({ points: await history(env, id, range) });
  }

  if (path === '/api/roblox/refresh' && request.method === 'POST') {
    if (!(await rateLimit(env, 'roblox_refresh', 1, 60_000))) throw new HttpError(429, 'rate_limited', 'Manual refresh is limited to once per minute');
    return json(await collect(env, { force: true }));
  }

  if (path === '/api/roblox/settings' && request.method === 'POST') {
    const body = await readJson<{ intervalMinutes?: unknown }>(request, 2048);
    const n = Number(body.intervalMinutes);
    if (!Number.isInteger(n) || n < 5 || n > 1440) throw new HttpError(400, 'invalid_interval', 'Interval must be 5–1440 minutes');
    await kvSet(env, 'roblox_interval_min', String(n));
    return json({ ok: true, intervalMinutes: n });
  }

  if (path === '/api/roblox/export' && request.method === 'GET') {
    const daily = await env.DB.prepare('SELECT * FROM roblox_daily ORDER BY universe_id, day').all();
    const hourly = await env.DB.prepare('SELECT * FROM roblox_hourly ORDER BY universe_id, hour').all();
    return json({ daily: daily.results, hourly: hourly.results });
  }

  if (path === '/api/roblox/analytics' && request.method === 'POST') {
    if (!env.ROBLOX_OPEN_CLOUD_KEY) throw new HttpError(412, 'not_configured', 'ROBLOX_OPEN_CLOUD_KEY is not set');
    if (!(await rateLimit(env, 'roblox_analytics', 60, HOUR))) throw new HttpError(429, 'rate_limited');
    const body = await readJson<{ universeId?: unknown; metric?: unknown; granularity?: unknown; startTime?: unknown; endTime?: unknown }>(request, 4096);
    const id = Number(body.universeId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, 'invalid_universe');
    if (typeof body.metric !== 'string' || !ANALYTICS_METRICS.has(body.metric)) throw new HttpError(400, 'invalid_metric');
    const granularity = body.granularity === 'OneWeek' || body.granularity === 'OneMonth' ? body.granularity : 'OneDay';
    const start = typeof body.startTime === 'string' ? new Date(body.startTime) : new Date(Date.now() - 30 * DAY);
    const end = typeof body.endTime === 'string' ? new Date(body.endTime) : new Date();
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new HttpError(400, 'invalid_range');
    const res = await fetch(`https://apis.roblox.com/analytics-query-api/v1/universes/${id}/metrics`, {
      method: 'POST',
      headers: { 'x-api-key': env.ROBLOX_OPEN_CLOUD_KEY, 'content-type': 'application/json', 'user-agent': UA },
      body: JSON.stringify({ metric: body.metric, granularity, startTime: start.toISOString(), endTime: end.toISOString() }),
    }).catch(() => null);
    if (!res) {
      await setIntegrationStatus(env, 'roblox_open_cloud', 'unavailable', 'network error');
      throw new HttpError(502, 'upstream_unavailable');
    }
    if (res.status === 401 || res.status === 403) {
      await setIntegrationStatus(env, 'roblox_open_cloud', 'auth_failed', `HTTP ${res.status}`);
      throw new HttpError(502, 'upstream_auth_failed', 'Roblox rejected the API key (check scope universe.analytics:read and experience access)');
    }
    if (res.status === 429) {
      await setIntegrationStatus(env, 'roblox_open_cloud', 'rate_limited', 'HTTP 429');
      throw new HttpError(429, 'upstream_rate_limited');
    }
    const data = (await res.json().catch(() => null)) as unknown;
    if (!res.ok && res.status !== 202) {
      await setIntegrationStatus(env, 'roblox_open_cloud', 'unavailable', `HTTP ${res.status}`);
      throw new HttpError(502, 'upstream_error');
    }
    await setIntegrationStatus(env, 'roblox_open_cloud', 'working', null);
    return json({ status: res.status, result: data });
  }

  throw new HttpError(404, 'not_found');
}
