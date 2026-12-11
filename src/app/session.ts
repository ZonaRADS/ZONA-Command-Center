/**
 * Application boot + mode management.
 *
 *  - Demo mode: fictional data generated in memory only. Never persisted, never synced,
 *    completely isolated from real data (different store contents, sync disabled).
 *  - Real mode: starts empty. Data lives in IndexedDB (if the offline cache is enabled)
 *    and syncs with the owner's Cloudflare backend when one is reachable.
 */
import { useSyncExternalStore } from 'react';
import type { SessionInfo } from '@shared/protocol';
import { ApiError, NetworkError, api } from '@/data/api';
import { LocalDB } from '@/data/idb';
import { getPrefs, setPrefs } from '@/data/settings';
import { store } from '@/data/store';
import { sync } from '@/data/sync';

export const REAL_DB = 'zona-real-v1';

export type BootState =
  | { phase: 'loading' }
  | { phase: 'welcome' }
  | { phase: 'auth'; setupRequired: boolean; message?: string }
  | { phase: 'ready'; mode: 'demo' | 'real'; backend: 'cloud' | 'local' | 'offline' };

let state: BootState = { phase: 'loading' };
const listeners = new Set<() => void>();
function set(s: BootState) {
  state = s;
  listeners.forEach((f) => f());
}
export function useBoot(): BootState {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => state,
  );
}
export function getBoot() {
  return state;
}

let localDb: LocalDB | null = null;

export async function boot() {
  const prefs = getPrefs();
  if (!prefs.mode) return set({ phase: 'welcome' });
  if (prefs.mode === 'demo') return enterDemo();
  return enterReal();
}

export async function enterDemo() {
  sync.stop();
  if (localDb) {
    localDb.close();
    localDb = null;
  }
  await store.attach(null);
  await store.reset();
  store.trackChanges = false;
  const { seedDemo } = await import('@/data/demo');
  seedDemo(store);
  setPrefs({ mode: 'demo' });
  set({ phase: 'ready', mode: 'demo', backend: 'local' });
}

async function openLocal(): Promise<void> {
  await store.reset();
  store.trackChanges = true;
  if (getPrefs().offlineCache && typeof indexedDB !== 'undefined') {
    try {
      localDb = await LocalDB.open(REAL_DB);
      await store.attach(localDb);
      if (navigator.storage?.persist) void navigator.storage.persist();
    } catch {
      localDb = null;
      await store.attach(null);
    }
  } else await store.attach(null);
}

export async function enterReal() {
  setPrefs({ mode: 'real' });
  set({ phase: 'loading' });
  await openLocal();
  let session: SessionInfo;
  try {
    session = await api.get<SessionInfo>('/api/auth/session', 8000);
  } catch (err) {
    if (err instanceof NetworkError) {
      // Offline launch: open cached data only if this device was previously signed in.
      if (getPrefs().lastAuthenticated && store.persistent) {
        sync.start();
        return set({ phase: 'ready', mode: 'real', backend: 'offline' });
      }
      return set({ phase: 'auth', setupRequired: false, message: 'You appear to be offline. Connect to sign in.' });
    }
    if (err instanceof ApiError && (err.code === 'no_backend' || err.status === 404)) {
      // No Worker behind this origin (e.g. plain `vite dev`): run as a local-only app on this device.
      return set({ phase: 'ready', mode: 'real', backend: 'local' });
    }
    return set({ phase: 'auth', setupRequired: false, message: 'The server is unavailable right now.' });
  }
  if (!session.authenticated) {
    setPrefs({ lastAuthenticated: false });
    return set({ phase: 'auth', setupRequired: session.setupRequired });
  }
  setPrefs({ lastAuthenticated: true });
  sync.start();
  set({ phase: 'ready', mode: 'real', backend: 'cloud' });
}

export async function afterSignIn() {
  setPrefs({ lastAuthenticated: true });
  await enterReal();
}

/** Signs out. Optionally wipes this device's cached copy (recommended on shared devices). */
export async function signOut(wipeLocal: boolean) {
  try {
    await api.post('/api/auth/logout');
  } catch {
    /* offline: the cookie is still cleared server-side on next request expiry */
  }
  sync.stop();
  setPrefs({ lastAuthenticated: false });
  if (wipeLocal) await clearLocalData();
  set({ phase: 'auth', setupRequired: false });
}

export async function clearLocalData() {
  await store.reset();
  if (localDb) {
    localDb.close();
    localDb = null;
  }
  await LocalDB.destroy(REAL_DB);
  if ('caches' in window) {
    for (const key of await caches.keys()) await caches.delete(key);
  }
}

export async function leaveDemo() {
  await store.reset();
  setPrefs({ mode: null });
  set({ phase: 'welcome' });
}

/** Re-opens the local database after the offline-cache preference changes. */
export async function applyOfflineCachePref(enabled: boolean) {
  setPrefs({ offlineCache: enabled });
  if (!enabled) {
    if (localDb) {
      localDb.close();
      localDb = null;
    }
    await LocalDB.destroy(REAL_DB);
    await store.attach(null);
  } else if (!localDb) {
    localDb = await LocalDB.open(REAL_DB);
    // Persist the in-memory state into the new database.
    const records = (await import('@shared/protocol')).COLLECTIONS.flatMap((c) => store.allRaw(c));
    await localDb.write([
      ...records.map((r) => ({ store: 'records' as const, put: r })),
      ...[...store.outbox.values()].map((o) => ({ store: 'outbox' as const, put: o })),
      ...[...store.meta.entries()].map(([key, value]) => ({ store: 'meta' as const, put: { key, value } })),
    ]);
    store.persistentAttachOnly(localDb);
  }
}
