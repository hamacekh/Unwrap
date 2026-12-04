// What this browser remembers about gifts, in IndexedDB. Content keys are stored as
// non-extractable CryptoKeys: page scripts can use them, but never read their bytes.

export interface RecipientRecord {
  giftId: string;
  role: 'recipient';
  token: string;
  contentKey: CryptoKey;
  unwrappedAt: string;
}

export interface OwnerRecord {
  giftId: string;
  role: 'owner';
  deleteToken: string;
  contentKey: CryptoKey;
  giftLink: string;
  deleteLink: string;
  hasPassword: boolean;
  createdAt: string;
}

export type GiftRecord = RecipientRecord | OwnerRecord;

const DB_NAME = 'rozbal';
const STORE = 'gifts';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'giftId' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = work(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/** Storage can be missing (private mode, blocked site data); the app then simply forgets. */
export const store = {
  async get(giftId: string): Promise<GiftRecord | null> {
    try {
      return ((await run('readonly', (s) => s.get(giftId))) as GiftRecord | undefined) ?? null;
    } catch {
      return null;
    }
  },
  async put(record: GiftRecord): Promise<void> {
    try {
      await run('readwrite', (s) => s.put(record));
    } catch {
      // ignore
    }
  },
  async remove(giftId: string): Promise<void> {
    try {
      await run('readwrite', (s) => s.delete(giftId));
    } catch {
      // ignore
    }
  },
};
