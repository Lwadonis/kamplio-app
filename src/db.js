const DB_NAME = 'kamplio_react_v1';
const DB_VER = 2;

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'key' });
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function cacheGet(key) {
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const r = db.transaction('kv', 'readonly').objectStore('kv').get(key);
      r.onsuccess = () => resolve(r.result ? r.result.val : null);
      r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

export async function cacheSet(key, val) {
  const db = await openDB();
  if (!db) return;
  try {
    db.transaction('kv', 'readwrite').objectStore('kv').put({ key, val, ts: Date.now() });
  } catch {}
}

export async function blobGet(key) {
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const r = db.transaction('blobs', 'readonly').objectStore('blobs').get(key);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

export async function blobSet(key, blob, mime = '') {
  const db = await openDB();
  if (!db) return;
  try {
    db.transaction('blobs', 'readwrite').objectStore('blobs').put({ key, blob, mime, ts: Date.now() });
  } catch {}
}

export async function blobDelete(key) {
  const db = await openDB();
  if (!db) return;
  try {
    db.transaction('blobs', 'readwrite').objectStore('blobs').delete(key);
  } catch {}
}

export async function cacheClearAll() {
  const db = await openDB();
  if (!db) return;
  try {
    const tx = db.transaction(['kv', 'outbox', 'blobs'], 'readwrite');
    tx.objectStore('kv').clear();
    tx.objectStore('outbox').clear();
    tx.objectStore('blobs').clear();
  } catch {}
}

export async function outboxAdd(item) {
  const db = await openDB();
  if (!db) return;
  try {
    db.transaction('outbox', 'readwrite').objectStore('outbox').add({ ...item, ts: Date.now() });
  } catch {}
}

export async function outboxAll() {
  const db = await openDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const r = db.transaction('outbox', 'readonly').objectStore('outbox').getAll();
      r.onsuccess = () => resolve(r.result || []);
      r.onerror = () => resolve([]);
    } catch { resolve([]); }
  });
}

export async function outboxDelete(id) {
  const db = await openDB();
  if (!db) return;
  try {
    db.transaction('outbox', 'readwrite').objectStore('outbox').delete(id);
  } catch {}
}
