/**
 * Sync engine: pull-then-push against the Worker's /api/sync endpoints.
 *
 * Triggers: launch, app resume (visibilitychange), connectivity regained, local edits (debounced)
 * and a 60 s foreground interval. Nothing polls while the app is hidden, and nothing relies on
 * iOS background execution.
 */
import { useSyncExternalStore } from 'react';
import { SYNC_LIMITS, type PullResponse, type PushResponse } from '@shared/protocol';
import { ApiError, AuthRequiredError, NetworkError, api } from './api';
import { type OutboxOp, store, uid } from './store';

export type SyncState = 'disabled' | 'idle' | 'syncing' | 'offline' | 'error' | 'auth_required';

export interface SyncStatus {
  state: SyncState;
  lastSyncAt: number | null;
  lastError: string | null;
  pending: number;
  conflicts: number;
  rejected: number;
}

const FOREGROUND_INTERVAL_MS = 60_000;

class SyncEngine {
  private status: SyncStatus = { state: 'disabled', lastSyncAt: null, lastError: null, pending: 0, conflicts: 0, rejected: 0 };
  private listeners = new Set<() => void>();
  private running = false;
  private again = false;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private enabled = false;
  private failures = 0;
  private teardown: (() => void) | null = null;

  get snapshot() {
    return this.status;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch, pending: store.outbox.size, conflicts: store.conflicts.size };
    this.listeners.forEach((fn) => fn());
  }

  deviceId(): string {
    let id = store.meta.get('deviceId') as string | undefined;
    if (!id) {
      id = uid('dev');
      store.setMeta('deviceId', id);
    }
    return id;
  }

  start() {
    if (this.enabled) return;
    this.enabled = true;
    store.onLocalChange = () => this.schedule(1200);
    const onVisible = () => {
      if (document.visibilityState === 'visible') this.schedule(100);
    };
    const onOnline = () => this.schedule(100);
    const onOffline = () => this.set({ state: 'offline' });
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onVisible);
    this.interval = setInterval(() => {
      if (document.visibilityState === 'visible') this.schedule(0);
    }, FOREGROUND_INTERVAL_MS);
    this.teardown = () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onVisible);
    };
    this.set({ state: navigator.onLine ? 'idle' : 'offline' });
    this.schedule(0);
  }

  stop() {
    this.enabled = false;
    store.onLocalChange = null;
    if (this.interval) clearInterval(this.interval);
    if (this.debounce) clearTimeout(this.debounce);
    this.teardown?.();
    this.set({ state: 'disabled' });
  }

  schedule(delay: number) {
    if (!this.enabled) return;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.syncNow(), delay);
    this.set({});
  }

  async syncNow(): Promise<void> {
    if (!this.enabled) return;
    if (this.running) {
      this.again = true;
      return;
    }
    if (!navigator.onLine) {
      this.set({ state: 'offline' });
      return;
    }
    this.running = true;
    this.set({ state: 'syncing' });
    try {
      do {
        this.again = false;
        await this.pull();
        await this.push();
      } while (this.again);
      this.failures = 0;
      this.set({ state: 'idle', lastSyncAt: Date.now(), lastError: null });
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        this.set({ state: 'auth_required', lastError: 'Session expired — sign in again' });
        window.dispatchEvent(new CustomEvent('zona:auth-required'));
      } else if (err instanceof NetworkError) {
        this.set({ state: 'offline', lastError: null });
      } else {
        this.failures++;
        const msg = err instanceof ApiError ? `${err.code}${err.status ? ` (${err.status})` : ''}` : 'Sync failed';
        this.set({ state: 'error', lastError: msg });
        // Bounded exponential backoff for retries: 5s, 10s, 20s … max 5 min.
        this.schedule(Math.min(300_000, 5000 * 2 ** Math.min(this.failures, 6)));
      }
    } finally {
      this.running = false;
      await store.flush();
    }
  }

  private async pull() {
    let cursor = (store.meta.get('cursor') as number | undefined) ?? 0;
    for (let page = 0; page < 200; page++) {
      const res = await api.get<PullResponse>(`/api/sync/pull?since=${cursor}&limit=${SYNC_LIMITS.pullPageSize}`);
      store.batch(() => {
        for (const rec of res.records) store.applyServer(rec);
      });
      cursor = res.cursor;
      store.setMeta('cursor', cursor);
      if (!res.hasMore) break;
    }
  }

  private async push() {
    for (let round = 0; round < 50 && store.outbox.size > 0; round++) {
      const ops: OutboxOp[] = [...store.outbox.values()].slice(0, SYNC_LIMITS.maxOpsPerPush).map((o) => ({ ...o }));
      ops.forEach((o) => store.inFlight.add(o.id));
      let res: PushResponse;
      try {
        res = await api.post<PushResponse>('/api/sync/push', {
          deviceId: this.deviceId(),
          ops: ops.map((o) => ({ opId: o.opId, id: o.id, collection: o.collection, baseVersion: o.baseVersion, data: o.data })),
        });
      } finally {
        ops.forEach((o) => store.inFlight.delete(o.id));
      }
      const byOp = new Map(ops.map((o) => [o.opId, o]));
      let rejected = this.status.rejected;
      store.batch(() => {
        for (const r of res.results) {
          const op = byOp.get(r.opId);
          if (!op) continue;
          if (r.status === 'ok') store.ackOp(op, r.version, r.updatedAt);
          else if (r.status === 'conflict') store.markConflict(op, r.server);
          else {
            rejected++;
            console.warn('sync op rejected', r.reason);
            store.dropOp(op);
          }
        }
      });
      // Advance the cursor past our own writes only if nothing else changed in between is handled by the next pull.
      this.set({ rejected });
      if (res.results.length === 0) break;
    }
  }
}

export const sync = new SyncEngine();

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(sync.subscribe, () => sync.snapshot);
}
