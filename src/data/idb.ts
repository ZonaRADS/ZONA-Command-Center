/** Tiny promise wrapper around IndexedDB (no dependency). */

export type StoreName = 'records' | 'outbox' | 'meta' | 'conflicts';
const STORES: StoreName[] = ['records', 'outbox', 'meta', 'conflicts'];
const DB_VERSION = 1;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export class LocalDB {
  private constructor(private db: IDBDatabase) {}

  static async open(name: string): Promise<LocalDB> {
    const open = indexedDB.open(name, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: s === 'meta' ? 'key' : 'id' });
      }
    };
    const db = await req(open);
    db.onversionchange = () => db.close();
    return new LocalDB(db);
  }

  async getAll<T>(store: StoreName): Promise<T[]> {
    return req(this.db.transaction(store, 'readonly').objectStore(store).getAll()) as Promise<T[]>;
  }

  async get<T>(store: StoreName, key: string): Promise<T | undefined> {
    return req(this.db.transaction(store, 'readonly').objectStore(store).get(key)) as Promise<T | undefined>;
  }

  /** Applies puts and deletes across stores in one transaction. */
  async write(ops: { store: StoreName; put?: unknown; del?: string }[]): Promise<void> {
    if (ops.length === 0) return;
    const stores = [...new Set(ops.map((o) => o.store))];
    const tx = this.db.transaction(stores, 'readwrite');
    for (const op of ops) {
      const s = tx.objectStore(op.store);
      if (op.put !== undefined) s.put(op.put);
      else if (op.del !== undefined) s.delete(op.del);
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async clear(): Promise<void> {
    const tx = this.db.transaction(STORES, 'readwrite');
    for (const s of STORES) tx.objectStore(s).clear();
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  close() {
    this.db.close();
  }

  static async destroy(name: string): Promise<void> {
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase(name);
      r.onsuccess = r.onerror = r.onblocked = () => resolve();
    });
  }
}
