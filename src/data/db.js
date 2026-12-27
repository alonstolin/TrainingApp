/**
 * Minimal promise wrapper over IndexedDB.
 *
 * IndexedDB rather than localStorage because: ~15k sets over three years is
 * roughly 2MB, uncomfortably close to Safari's ~5MB localStorage cap; and
 * localStorage is synchronous, so every write would parse and re-stringify the
 * entire history on the main thread — mid-set, on a phone.
 *
 * Granularity is one record per SESSION (~2–4KB), not one per set and not one
 * giant blob. Small atomic writes, no index gymnastics.
 */

const DB_NAME = 'training-app';
// v2 added the routes store. onupgradeneeded only creates what is missing, so
// an upgrade keeps every session exactly where it was. v3 added machines (with
// their photos) and packs (the imported programs file).
const DB_VERSION = 3;

export const STORES = {
  sessions: 'sessions',
  meta: 'meta',
  backups: 'backups',
  routes: 'routes',
  machines: 'machines',
  packs: 'packs',
};

let dbPromise = null;

export function openDb() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (ev) => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.sessions)) {
        const store = db.createObjectStore(STORES.sessions, { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
        store.createIndex('kind', 'kind', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.meta)) {
        db.createObjectStore(STORES.meta, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.backups)) {
        db.createObjectStore(STORES.backups, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.routes)) {
        db.createObjectStore(STORES.routes, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.machines)) {
        db.createObjectStore(STORES.machines, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.packs)) {
        db.createObjectStore(STORES.packs, { keyPath: 'id' });
      }
      void ev;
    };

    req.onsuccess = () => {
      const db = req.result;
      // A second tab requesting a version bump must not be blocked forever.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB upgrade blocked by another tab'));
  });

  return dbPromise;
}

function tx(db, storeNames, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeNames, mode);
    let result;
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('Transaction aborted'));
    try {
      result = fn(t);
    } catch (e) {
      // Otherwise what was written before the error would still be kept.
      t.abort();
      reject(e);
    }
  });
}

const wrap = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export async function getAll(storeName) {
  const db = await openDb();
  const t = db.transaction([storeName], 'readonly');
  return wrap(t.objectStore(storeName).getAll()).then((r) => r ?? []);
}

export async function put(storeName, value) {
  const db = await openDb();
  return tx(db, [storeName], 'readwrite', (t) => t.objectStore(storeName).put(value));
}

export async function putMany(storeName, values) {
  const db = await openDb();
  return tx(db, [storeName], 'readwrite', (t) => {
    const store = t.objectStore(storeName);
    for (const v of values) store.put(v);
  });
}

export async function del(storeName, key) {
  const db = await openDb();
  return tx(db, [storeName], 'readwrite', (t) => t.objectStore(storeName).delete(key));
}

export async function clear(storeName) {
  const db = await openDb();
  return tx(db, [storeName], 'readwrite', (t) => t.objectStore(storeName).clear());
}

export async function get(storeName, key) {
  const db = await openDb();
  const t = db.transaction([storeName], 'readonly');
  return wrap(t.objectStore(storeName).get(key));
}

/**
 * Replace the contents of several stores, all or nothing: an import that runs
 * out of room half way must leave the phone as it was.
 *
 * @param byStore { storeName: values }
 */
export async function replaceStores(byStore) {
  const db = await openDb();
  return tx(db, Object.keys(byStore), 'readwrite', (t) => {
    for (const [name, values] of Object.entries(byStore)) {
      const store = t.objectStore(name);
      store.clear();
      for (const v of values) store.put(v);
    }
  });
}

/**
 * Ask the browser to protect this origin from eviction under storage pressure.
 * Called on EVERY launch, not once: Safari grants heuristically (and favours
 * home-screen web apps), and the grant is not reliably sticky.
 */
export async function requestPersistence() {
  try {
    if (!navigator.storage?.persist) return { supported: false, persisted: false };
    const already = await navigator.storage.persisted?.();
    const persisted = already || (await navigator.storage.persist());
    return { supported: true, persisted };
  } catch {
    return { supported: false, persisted: false };
  }
}

export async function storageEstimate() {
  try {
    if (!navigator.storage?.estimate) return null;
    const { usage, quota } = await navigator.storage.estimate();
    return { usage, quota };
  } catch {
    return null;
  }
}

/** Nuclear option, exposed in Settings. Never called automatically. */
export async function wipeAll() {
  await Promise.all(Object.values(STORES).map(clear));
}
