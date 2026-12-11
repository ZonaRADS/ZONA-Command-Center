/**
 * Server-derived data (Roblox stats, integrations, prices) with an in-memory cache,
 * request de-duplication and foreground-only refresh. Demo mode serves fictional data.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { IntegrationStatus, RobloxGameStats, RobloxSeriesPoint } from '@shared/protocol';
import { getBoot, useBoot } from '@/app/session';
import { ApiError, api } from './api';

interface Entry<T> {
  data?: T;
  error?: string;
  at: number;
  loading: boolean;
}

const cache = new Map<string, Entry<unknown>>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let version = 0;
function emit() {
  version++;
  listeners.forEach((f) => f());
}

export type Source<T> = () => Promise<T>;

async function load<T>(key: string, src: Source<T>) {
  if (inflight.has(key)) return inflight.get(key);
  const prev = cache.get(key);
  cache.set(key, { ...(prev ?? { at: 0 }), loading: true } as Entry<unknown>);
  emit();
  const p = src()
    .then((data) => {
      cache.set(key, { data, at: Date.now(), loading: false });
    })
    .catch((err: unknown) => {
      const msg = err instanceof ApiError ? err.message || err.code : 'Unavailable';
      cache.set(key, { ...(prev ?? {}), error: msg, at: Date.now(), loading: false } as Entry<unknown>);
    })
    .finally(() => {
      inflight.delete(key);
      emit();
    });
  inflight.set(key, p);
  return p;
}

export function invalidate(prefix: string) {
  for (const k of cache.keys()) if (k.startsWith(prefix)) cache.delete(k);
  emit();
}

/** Fetches `key` when stale (ttl) and refreshes every `refreshMs` while the page is visible. */
export function useRemote<T>(key: string | null, src: Source<T>, opts: { ttl?: number; refreshMs?: number } = {}): Entry<T> & { reload: () => void } {
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => version,
  );
  const ttl = opts.ttl ?? 60_000;
  useEffect(() => {
    if (!key) return;
    const e = cache.get(key);
    if (!e || Date.now() - e.at > ttl) void load(key, src);
    if (!opts.refreshMs) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void load(key, src);
    }, opts.refreshMs);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ttl, opts.refreshMs]);
  const entry = (key ? cache.get(key) : undefined) as Entry<T> | undefined;
  return { ...(entry ?? { at: 0, loading: !!key }), reload: () => key && void load(key, src) };
}

// ── Roblox ──────────────────────────────────────────────────────────────────
export interface RobloxSummary {
  games: RobloxGameStats[];
  intervalMinutes: number;
  effectiveIntervalMinutes: number;
  serverTime: number;
  demo?: boolean;
}

export function useRobloxAvailability(): 'cloud' | 'demo' | 'unavailable' {
  const boot = useBoot();
  if (boot.phase !== 'ready') return 'unavailable';
  if (boot.mode === 'demo') return 'demo';
  return boot.backend === 'cloud' || boot.backend === 'offline' ? 'cloud' : 'unavailable';
}

export function useRobloxSummary() {
  const avail = useRobloxAvailability();
  const key = avail === 'unavailable' ? null : `roblox:summary:${avail}`;
  return useRemote<RobloxSummary>(
    key,
    async () => {
      if (getBoot().phase === 'ready' && (getBoot() as { mode: string }).mode === 'demo') {
        const { demoRobloxSummary } = await import('./demo');
        return demoRobloxSummary();
      }
      return api.get<RobloxSummary>(`/api/roblox/summary?tzOffset=${new Date().getTimezoneOffset()}`);
    },
    { ttl: 60_000, refreshMs: 120_000 },
  );
}

export function useRobloxHistory(universeId: number | null, range: string) {
  const avail = useRobloxAvailability();
  const key = universeId && avail !== 'unavailable' ? `roblox:history:${avail}:${universeId}:${range}` : null;
  return useRemote<{ points: RobloxSeriesPoint[] }>(
    key,
    async () => {
      if (avail === 'demo') {
        const { demoRobloxHistory } = await import('./demo');
        return { points: demoRobloxHistory(universeId!, range) };
      }
      return api.get(`/api/roblox/history?universeId=${universeId}&range=${range}`);
    },
    { ttl: range === '24h' ? 120_000 : 600_000 },
  );
}

export function useIntegrations() {
  const avail = useRobloxAvailability();
  return useRemote<{ integrations: IntegrationStatus[] }>(avail === 'cloud' ? 'integrations' : null, () => api.get('/api/integrations'), { ttl: 60_000 });
}

/** Tracks "now" with a coarse tick so relative timestamps stay fresh without re-render storms. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
