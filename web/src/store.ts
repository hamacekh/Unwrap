// What this browser remembers about gifts. Two levels, because there is no consent banner:
// - `store` (IndexedDB) lasts until the gift expires, and only if the user ticked the box for it.
//   Content keys are kept as non-extractable CryptoKeys: page scripts can use them, but never read
//   their bytes.
// - `tabTokens` (sessionStorage) lasts until the tab closes, so a reload doesn't cost another unwrap.
//   Each tab can clear only its own, so "forget all" also tells the other open tabs.

export interface RecipientRecord {
  giftId: string;
  role: 'recipient';
  token: string;
  contentKey: CryptoKey;
  unwrappedAt: string;
  /** Missing in records written before expiry was stored. */
  expiresAt?: string;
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
  /** Missing in records written before expiry was stored. */
  expiresAt?: string;
}

export type GiftRecord = RecipientRecord | OwnerRecord;

const DB_NAME = 'rozbal';
const STORE = 'gifts';

/**
 * Resolves to null if there is no database and `create` is false. Someone who only looks around must
 * leave with nothing stored, so reading never creates the database.
 */
function open(create: boolean): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    let missing = false;
    request.onupgradeneeded = () => {
      if (create) {
        request.result.createObjectStore(STORE, { keyPath: 'giftId' });
      } else {
        missing = true;
        request.transaction?.abort();
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = (event) => {
      event.preventDefault();
      if (missing) resolve(null);
      else reject(request.error);
    };
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
  create = false,
): Promise<T | undefined> {
  const db = await open(create);
  if (!db) return undefined;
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
  async all(): Promise<GiftRecord[]> {
    try {
      return ((await run('readonly', (s) => s.getAll())) as GiftRecord[] | undefined) ?? [];
    } catch {
      return [];
    }
  },
  async put(record: GiftRecord): Promise<void> {
    try {
      await run('readwrite', (s) => s.put(record), true);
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
  /** Updates the record only if it is still there, in one transaction, so a forgotten gift stays forgotten. */
  async setExpiry(giftId: string, expiresAt: string): Promise<void> {
    try {
      await run('readwrite', (s) => {
        const request = s.get(giftId);
        request.addEventListener('success', () => {
          if (request.result) s.put({ ...(request.result as GiftRecord), expiresAt });
        });
        return request;
      });
    } catch {
      // ignore
    }
  },
  /** Forgets every gift, including the tokens of all open tabs. Returns false if the browser refused. */
  forgetAll(): Promise<boolean> {
    tabTokens.clear();
    try {
      const channel = new BroadcastChannel(FORGET_CHANNEL);
      channel.postMessage(null);
      channel.close();
    } catch {
      // ignore
    }
    return new Promise((resolve) => {
      try {
        const request = indexedDB.deleteDatabase(DB_NAME);
        request.onsuccess = () => resolve(true);
        request.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  },
};

const TOKEN_PREFIX = 'rozbal.token.';
const FORGET_CHANNEL = 'rozbal.forget';

/** Runs on every page, because a tab keeps its tokens when it moves on from the gift. */
export function forgetWithOtherTabs(): void {
  try {
    new BroadcastChannel(FORGET_CHANNEL).onmessage = () => tabTokens.clear();
  } catch {
    // ignore
  }
}

/** Unwrap tokens of this tab. No key is kept: the page derives it again from the link and password. */
export const tabTokens = {
  get(giftId: string): string | null {
    try {
      return sessionStorage.getItem(TOKEN_PREFIX + giftId);
    } catch {
      return null;
    }
  },
  put(giftId: string, token: string): void {
    try {
      sessionStorage.setItem(TOKEN_PREFIX + giftId, token);
    } catch {
      // ignore
    }
  },
  remove(giftId: string): void {
    try {
      sessionStorage.removeItem(TOKEN_PREFIX + giftId);
    } catch {
      // ignore
    }
  },
  clear(): void {
    try {
      for (const key of Object.keys(sessionStorage)) if (key.startsWith(TOKEN_PREFIX)) sessionStorage.removeItem(key);
    } catch {
      // ignore
    }
  },
};
