/**
 * Local-first record store.
 *
 * All reads come from memory (instant UI). Writes update memory synchronously, are persisted
 * to IndexedDB in small batches (when the offline cache is enabled) and are queued in an
 * outbox for the sync engine. React components subscribe per collection.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { COLLECTIONS, type CollectionName, type SyncRecord } from '@shared/protocol';
import type { WithId } from './types';
import { LocalDB, type StoreName } from './idb';

export interface LocalRecord {
  id: string;
  collection: CollectionName;
  data: Record<string, unknown> | null;
  version: number; // last server version this device knows (0 = never synced)
  updatedAt: number;
  deleted: boolean;
}

export interface OutboxOp {
  id: string; // record id (one pending op per record; later edits coalesce)
  opId: string;
  collection: CollectionName;
  baseVersion: number;
  data: Record<string, unknown> | null;
  queuedAt: number;
  attempts: number;
}

export interface Conflict {
  id: string;
  collection: CollectionName;
  local: Record<string, unknown> | null;
  server: SyncRecord;
  detectedAt: number;
}

let counter = 0;
export function uid(prefix = ''): string {
  const rand = crypto.getRandomValues(new Uint32Array(2));
  counter = (counter + 1) % 1296;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36).padStart(2, '0')}${rand[0]!.toString(36)}${rand[1]!.toString(36)}`.slice(0, 40);
}

type Listener = () => void;

export class RecordStore {
  private cols = new Map<CollectionName, Map<string, LocalRecord>>();
  private versions = new Map<CollectionName, number>();
  private snapshots = new Map<CollectionName, { v: number; list: WithId<Record<string, unknown>>[] }>();
  private listeners = new Map<CollectionName | '*', Set<Listener>>();
  outbox = new Map<string, OutboxOp>();
  conflicts = new Map<string, Conflict>();
  meta = new Map<string, unknown>();
  private db: LocalDB | null = null;
  private pendingWrites: { store: StoreName; put?: unknown; del?: string }[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  /** Called after local mutations so the sync engine can schedule a push. */
  onLocalChange: (() => void) | null = null;
  /** When false (demo mode) mutations are not queued for sync. */
  trackChanges = true;

  constructor() {
    for (const c of COLLECTIONS) this.cols.set(c, new Map());
  }

  async attach(db: LocalDB | null) {
    this.db = db;
    if (!db) return;
    const [records, outbox, conflicts, meta] = await Promise.all([
      db.getAll<LocalRecord>('records'),
      db.getAll<OutboxOp>('outbox'),
      db.getAll<Conflict>('conflicts'),
      db.getAll<{ key: string; value: unknown }>('meta'),
    ]);
    for (const r of records) this.cols.get(r.collection)?.set(r.id, r);
    for (const o of outbox) this.outbox.set(o.id, o);
    for (const c of conflicts) this.conflicts.set(c.id, c);
    for (const m of meta) this.meta.set(m.key, m.value);
    for (const c of COLLECTIONS) this.bump(c);
    this.emit('*');
  }

  /** Attaches a database without loading from it (used when enabling the offline cache later). */
  persistentAttachOnly(db: LocalDB) {
    this.db = db;
  }

  get persistent() {
    return this.db !== null;
  }

  // ── Subscriptions ──
  subscribe(name: CollectionName | '*', fn: Listener): () => void {
    let set = this.listeners.get(name);
    if (!set) this.listeners.set(name, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }

  private emit(name: CollectionName | '*') {
    this.listeners.get(name)?.forEach((fn) => fn());
    if (name !== '*') this.listeners.get('*')?.forEach((fn) => fn());
  }

  private bump(name: CollectionName) {
    this.versions.set(name, (this.versions.get(name) ?? 0) + 1);
  }

  version(name: CollectionName): number {
    return this.versions.get(name) ?? 0;
  }

  list<T>(name: CollectionName): WithId<T>[] {
    const v = this.version(name);
    const snap = this.snapshots.get(name);
    if (snap && snap.v === v) return snap.list as WithId<T>[];
    const list: WithId<Record<string, unknown>>[] = [];
    for (const r of this.cols.get(name)!.values()) {
      if (!r.deleted && r.data) list.push({ ...r.data, id: r.id, _updatedAt: r.updatedAt });
    }
    this.snapshots.set(name, { v, list });
    return list as WithId<T>[];
  }

  get<T>(name: CollectionName, id: string): WithId<T> | undefined {
    const r = this.cols.get(name)?.get(id);
    if (!r || r.deleted || !r.data) return undefined;
    return { ...(r.data as T), id: r.id, _updatedAt: r.updatedAt };
  }

  raw(name: CollectionName, id: string): LocalRecord | undefined {
    return this.cols.get(name)?.get(id);
  }

  allRaw(name: CollectionName): LocalRecord[] {
    return [...this.cols.get(name)!.values()];
  }

  // ── Mutations ──
  create<T extends object>(name: CollectionName, data: T, id: string = uid()): string {
    this.write(name, id, data as Record<string, unknown>);
    return id;
  }

  update<T extends object>(name: CollectionName, id: string, patch: Partial<T>): void {
    const cur = this.cols.get(name)?.get(id);
    if (!cur || cur.deleted) return;
    this.write(name, id, { ...(cur.data ?? {}), ...(patch as Record<string, unknown>) });
  }

  put<T extends object>(name: CollectionName, id: string, data: T): void {
    this.write(name, id, data as Record<string, unknown>);
  }

  remove(name: CollectionName, id: string): void {
    const cur = this.cols.get(name)?.get(id);
    if (!cur || cur.deleted) return;
    this.write(name, id, null);
  }

  /** Many writes with a single notification (imports, restores, demo seeding). */
  batch(fn: () => void) {
    this.batching++;
    try {
      fn();
    } finally {
      this.batching--;
      if (this.batching === 0) {
        for (const c of this.dirtyCols) {
          this.bump(c);
          this.emit(c);
        }
        this.dirtyCols.clear();
      }
    }
  }
  private batching = 0;
  private dirtyCols = new Set<CollectionName>();

  /** Record ids whose ops are currently being pushed (set by the sync engine). */
  inFlight = new Set<string>();

  private write(name: CollectionName, id: string, data: Record<string, unknown> | null) {
    const map = this.cols.get(name);
    if (!map) throw new Error(`Unknown collection ${name}`);
    const cur = map.get(id);
    const existing = this.outbox.get(id);
    const now = Date.now();
    const neverSynced = (!cur || cur.version === 0) && !this.inFlight.has(id);
    if (data === null && (neverSynced || !this.trackChanges)) {
      // The server has never seen this record: remove it entirely (no tombstone needed).
      map.delete(id);
      this.queueWrite({ store: 'records', del: id });
      if (existing) {
        this.outbox.delete(id);
        this.queueWrite({ store: 'outbox', del: id });
      }
    } else {
      const rec: LocalRecord = { id, collection: name, data, version: cur?.version ?? 0, updatedAt: now, deleted: data === null };
      map.set(id, rec);
      this.queueWrite({ store: 'records', put: rec });
      if (this.trackChanges) {
        const op: OutboxOp = {
          id,
          opId: uid('op'),
          collection: name,
          baseVersion: existing?.baseVersion ?? cur?.version ?? 0,
          data,
          queuedAt: now,
          attempts: 0,
        };
        this.outbox.set(id, op);
        this.queueWrite({ store: 'outbox', put: op });
      }
    }
    this.changed(name);
    if (this.trackChanges) this.onLocalChange?.();
  }

  private changed(name: CollectionName) {
    if (this.batching > 0) {
      this.dirtyCols.add(name);
      return;
    }
    this.bump(name);
    this.emit(name);
  }

  // ── Sync engine hooks ──
  /** Applies a record from the server unless the device has a pending local edit for it. */
  applyServer(rec: SyncRecord): 'applied' | 'skipped' {
    if (this.outbox.has(rec.id)) return 'skipped';
    const conflict = this.conflicts.get(rec.id);
    if (conflict) {
      conflict.server = rec;
      this.queueWrite({ store: 'conflicts', put: conflict });
      return 'skipped';
    }
    const map = this.cols.get(rec.collection);
    if (!map) return 'skipped';
    if (rec.deleted) {
      map.delete(rec.id);
      this.queueWrite({ store: 'records', del: rec.id });
    } else {
      const local: LocalRecord = { id: rec.id, collection: rec.collection, data: rec.data, version: rec.version, updatedAt: rec.updatedAt, deleted: false };
      map.set(rec.id, local);
      this.queueWrite({ store: 'records', put: local });
    }
    this.changed(rec.collection);
    return 'applied';
  }

  ackOp(op: OutboxOp, version: number, updatedAt: number) {
    const rec = this.cols.get(op.collection)?.get(op.id);
    if (rec) {
      rec.version = version;
      if (rec.deleted) {
        this.cols.get(op.collection)!.delete(op.id);
        this.queueWrite({ store: 'records', del: op.id });
      } else {
        rec.updatedAt = updatedAt;
        this.queueWrite({ store: 'records', put: rec });
      }
    }
    const cur = this.outbox.get(op.id);
    if (cur && cur.opId === op.opId) {
      this.outbox.delete(op.id);
      this.queueWrite({ store: 'outbox', del: op.id });
    } else if (cur) {
      // Edited again while the push was in flight: rebase the newer op on the acknowledged version.
      cur.baseVersion = version;
      this.queueWrite({ store: 'outbox', put: cur });
    }
  }

  markConflict(op: OutboxOp, server: SyncRecord) {
    const conflict: Conflict = { id: op.id, collection: op.collection, local: op.data, server, detectedAt: Date.now() };
    this.conflicts.set(op.id, conflict);
    this.outbox.delete(op.id);
    this.queueWrite({ store: 'conflicts', put: conflict });
    this.queueWrite({ store: 'outbox', del: op.id });
    this.emit('*');
  }

  dropOp(op: OutboxOp) {
    if (this.outbox.get(op.id)?.opId === op.opId) {
      this.outbox.delete(op.id);
      this.queueWrite({ store: 'outbox', del: op.id });
    }
  }

  resolveConflict(id: string, choice: 'mine' | 'server') {
    const c = this.conflicts.get(id);
    if (!c) return;
    this.conflicts.delete(id);
    this.queueWrite({ store: 'conflicts', del: id });
    if (choice === 'server') {
      this.applyServer(c.server);
    } else {
      const map = this.cols.get(c.collection)!;
      const rec: LocalRecord = { id, collection: c.collection, data: c.local, version: c.server.version, updatedAt: Date.now(), deleted: c.local === null };
      map.set(id, rec);
      this.queueWrite({ store: 'records', put: rec });
      const op: OutboxOp = { id, opId: uid('op'), collection: c.collection, baseVersion: c.server.version, data: c.local, queuedAt: Date.now(), attempts: 0 };
      this.outbox.set(id, op);
      this.queueWrite({ store: 'outbox', put: op });
      this.changed(c.collection);
      this.onLocalChange?.();
    }
    this.emit('*');
  }

  setMeta(key: string, value: unknown) {
    this.meta.set(key, value);
    this.queueWrite({ store: 'meta', put: { key, value } });
  }

  // ── Persistence batching ──
  private queueWrite(op: { store: StoreName; put?: unknown; del?: string }) {
    if (!this.db) return;
    this.pendingWrites.push(op);
    // Coalesce writes from the same tick, but commit almost immediately so a quick close or reload never loses an edit.
    if (!this.flushTimer) this.flushTimer = setTimeout(() => void this.flush(), 0);
  }

  async flush(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const ops = this.pendingWrites;
    this.pendingWrites = [];
    if (this.db && ops.length) {
      try {
        await this.db.write(ops);
      } catch (err) {
        console.error('IndexedDB write failed', err);
      }
    }
  }

  /** Wipes memory (and IndexedDB if attached). */
  async reset() {
    for (const c of COLLECTIONS) {
      this.cols.get(c)!.clear();
      this.bump(c);
    }
    this.outbox.clear();
    this.conflicts.clear();
    this.meta.clear();
    this.pendingWrites = [];
    if (this.db) await this.db.clear();
    for (const c of COLLECTIONS) this.emit(c);
    this.emit('*');
  }

  counts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const c of COLLECTIONS) out[c] = this.list(c).length;
    return out;
  }
}

export const store = new RecordStore();

// ── React bindings ──
export function useCollection<T>(name: CollectionName): WithId<T>[] {
  return useSyncExternalStore(
    (fn) => store.subscribe(name, fn),
    () => store.list<T>(name),
  );
}

export function useRecord<T>(name: CollectionName, id: string | undefined): WithId<T> | undefined {
  const list = useCollection<T>(name);
  return useMemo(() => (id ? list.find((r) => r.id === id) : undefined), [list, id]);
}

/** Re-renders on any store change (sync status, conflicts, counts). */
export function useStoreTick(): number {
  return useSyncExternalStore(
    (fn) => store.subscribe('*', fn),
    () => storeTick(),
  );
}
let tick = 0;
store.subscribe('*', () => {
  tick++;
});
function storeTick() {
  return tick;
}
