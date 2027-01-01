import { changeItem } from '../../../core/assets/library/items.js';
import { validItem } from '../../../core/assets/library/validate.js';

function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // randomUUID requires a secure context. Support local HTTP previews on other devices too.
  return Array.from(crypto.getRandomValues(new Uint8Array(18)), (n) => n.toString(16).padStart(2, '0')).join('');
}

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('repokit-asset-library', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('items', { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

// One transaction per user action. Only report success after the browser commits the write.
export async function accessLibrary(command) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('items', command ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('items'), read = store.getAll();
      let result;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error);
      read.onsuccess = () => {
        try {
          let items = read.result.filter(validItem);
          const skipped = read.result.length - items.length;
          let saved;
          if (command) {
            saved = changeItem(items, command, command.target?.id ?? newId(), Date.now());
            if (saved) {
              if (!validItem(saved)) throw new Error('Could not save these settings. Your draft is still open.');
              store.put(saved);
            } else store.delete(command.target.id);
            items = items.filter((item) => item.id !== command.target?.id);
            if (saved) items.push(saved);
          }
          result = { items, saved, skipped };
        } catch (error) {
          reject(error);
          transaction.abort();
        }
      };
    });
  } finally { db.close(); }
}

export function storageMessage(error) {
  if (error?.name === 'QuotaExceededError') return 'Browser storage is full. Free some space or export the code instead.';
  if (error?.name === 'Error') return error.message;
  return 'My Library could not access browser storage. Allow site data and try again. Your editors and code exports still work.';
}
