const DB_NAME = 'saharanpur_vi_models_v1';
const DB_VERSION = 1;
const STORE_NAME = 'files';

export interface StoredModelRecord {
  key: string;
  name: string;
  mimeType: string;
  buffer: ArrayBuffer;
  savedAt: number;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open model store'));
  });
}

export async function saveStoredFile(key: string, file: File): Promise<void> {
  try {
    const buffer = await file.arrayBuffer();
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const record: StoredModelRecord = {
        key,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        buffer,
        savedAt: Date.now(),
      };
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to save model'));
    });
    db.close();
  } catch {
    // Ignore storage errors gracefully (private mode / quota)
  }
}

export async function deleteStoredFile(key: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to delete model'));
    });
    db.close();
  } catch {
    // Ignore
  }
}

export async function deleteStoredFilesByPrefix(prefix: string): Promise<void> {
  try {
    const all = await loadAllStoredFiles();
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const rec of all) {
        if (rec.key.startsWith(prefix)) store.delete(rec.key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to clear models'));
    });
    db.close();
  } catch {
    // Ignore
  }
}

export async function loadAllStoredFiles(): Promise<Array<{ key: string; file: File; savedAt: number }>> {
  try {
    const db = await openDB();
    const records = await new Promise<StoredModelRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredModelRecord[]) || []);
      req.onerror = () => reject(req.error || new Error('Failed to read models'));
    });
    db.close();
    return records.map((r) => ({
      key: r.key,
      file: new File([r.buffer], r.name, { type: r.mimeType }),
      savedAt: r.savedAt,
    }));
  } catch {
    return [];
  }
}
