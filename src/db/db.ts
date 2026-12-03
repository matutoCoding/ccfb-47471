// ============================================================
// IndexedDB 轻量封装（网具 / 网板 / 工况 / 航次 / KV）
// 无第三方依赖；所有持久化数据均在浏览器本地。
// ============================================================

export const DB_NAME = 'trawl-net-sim-db';
export const DB_VERSION = 1;

export type StoreName = 'gears' | 'boards' | 'conditions' | 'voyages' | 'kv';

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('gears')) db.createObjectStore('gears', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('boards')) db.createObjectStore('boards', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('conditions')) db.createObjectStore('conditions', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('voyages')) db.createObjectStore('voyages', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export function idbGetAll<T>(store: StoreName): Promise<T[]> {
  return tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
}

export function idbGet<T>(store: StoreName, id: string): Promise<T | undefined> {
  return tx<T | undefined>(store, 'readonly', (s) => s.get(id) as IDBRequest<T | undefined>);
}

export function idbPut<T extends object>(store: StoreName, value: T): Promise<void> {
  return tx(store, 'readwrite', (s) => s.put(value)).then(() => undefined);
}

export async function idbBulkPut<T extends { id: string }>(store: StoreName, values: T[]): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(store, 'readwrite');
    const s = t.objectStore(store);
    for (const v of values) s.put(v);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

export function idbDelete(store: StoreName, id: string): Promise<void> {
  return tx(store, 'readwrite', (s) => s.delete(id)).then(() => undefined);
}

export async function idbClear(store: StoreName): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(store, 'readwrite');
    t.objectStore(store).clear();
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  const row = await idbGet<{ key: string; value: T }>('kv', key);
  return row?.value;
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  await idbPut('kv', { key, value });
}
