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

const tokenOf = (record: GiftRecord): string => (record.role === 'owner' ? record.deleteToken : record.token);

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
    // Waits for the whole transaction, so a write is safe once this resolves, even if the tab closes.
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Storage can be missing (private mode, blocked site data) or full. Reading then finds nothing and
 * deleting has nothing to do; only `remember` reports it, because the user asked for it.
 */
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
  /**
   * Reads and writes in one transaction, so tabs can't undo each other's work. `change` returns the
   * new record, null to delete it, or undefined to leave it as it is. Returns false if it failed.
   */
  async update(
    giftId: string,
    change: (record: GiftRecord | undefined) => GiftRecord | null | undefined,
    create = false,
  ): Promise<boolean> {
    try {
      await run(
        'readwrite',
        (s) => {
          const request = s.get(giftId);
          request.addEventListener('success', () => {
            const next = change(request.result as GiftRecord | undefined);
            if (next) s.put(next);
            else if (next === null) s.delete(giftId);
          });
          return request;
        },
        create,
      );
      return true;
    } catch {
      return false;
    }
  },
  /**
   * Remembers a gift, unless all gifts were forgotten since `since`, a `forgetCount()` from when the
   * user started. Another tab can forget them at any moment, and its message may arrive only after the
   * write, so `forgetHere` also undoes what this page wrote. Never replaces the sender's own record,
   * which holds the delete link. Returns false if the gift isn't remembered in the end.
   */
  async remember(record: GiftRecord, since: number): Promise<boolean> {
    if (forgotten !== since) return false;
    writtenHere.set(record.giftId, tokenOf(record));
    const saved = await store.update(record.giftId, (existing) => (existing?.role === 'owner' ? undefined : record), true);
    return saved && forgotten === since;
  },
  /** Forgets a gift only if it was remembered with this token, not by another tab. */
  async forgetToken(giftId: string, token: string): Promise<void> {
    await store.update(giftId, (existing) => (existing && tokenOf(existing) === token ? null : undefined));
  },
  async remove(giftId: string): Promise<void> {
    try {
      await run('readwrite', (s) => s.delete(giftId));
    } catch {
      // ignore
    }
  },
  /** Only if the record is still there, so a forgotten gift stays forgotten. */
  async setExpiry(giftId: string, expiresAt: string): Promise<void> {
    await store.update(giftId, (existing) => existing && { ...existing, expiresAt });
  },
  /**
   * Forgets every gift, including the tokens of all open tabs. Returns false if the browser refused
   * either part, so the page never says all is forgotten while another tab may still know a gift.
   * Empties the database instead of deleting it: deleting waits for every tab that has it open.
   */
  async forgetAll(): Promise<boolean> {
    forgetHere();
    let told = true;
    try {
      const channel = new BroadcastChannel(FORGET_CHANNEL);
      channel.postMessage(null);
      channel.close();
    } catch {
      told = false;
    }
    try {
      await run('readwrite', (s) => s.clear());
      return told;
    } catch {
      return false;
    }
  },
};

const TOKEN_PREFIX = 'rozbal.token.';
const FORGET_CHANNEL = 'rozbal.forget';

let forgotten = 0;
/** Gifts this page has remembered, with the token of its own record. */
const writtenHere = new Map<string, string>();

function forgetHere(): void {
  forgotten += 1;
  tabTokens.clear();
  for (const [giftId, token] of writtenHere) void store.forgetToken(giftId, token);
  writtenHere.clear();
}

/** How many times all gifts were forgotten, in any tab, since this page opened. */
export const forgetCount = (): number => forgotten;

/** Runs on every page, because a tab keeps its tokens when it moves on from the gift. */
export function forgetWithOtherTabs(): void {
  try {
    new BroadcastChannel(FORGET_CHANNEL).onmessage = forgetHere;
  } catch {
    // ignore
  }
}

/** Without sessionStorage, tokens last at least until a reload, so trying again costs no unwrap. */
const inMemory = new Map<string, string>();

/** Unwrap tokens of this tab. No key is kept: the page derives it again from the link and password. */
export const tabTokens = {
  get(giftId: string): string | null {
    const token = inMemory.get(giftId);
    if (token) return token;
    try {
      return sessionStorage.getItem(TOKEN_PREFIX + giftId);
    } catch {
      return null;
    }
  },
  put(giftId: string, token: string): void {
    inMemory.set(giftId, token);
    try {
      sessionStorage.setItem(TOKEN_PREFIX + giftId, token);
    } catch {
      // ignore
    }
  },
  remove(giftId: string): void {
    inMemory.delete(giftId);
    try {
      sessionStorage.removeItem(TOKEN_PREFIX + giftId);
    } catch {
      // ignore
    }
  },
  clear(): void {
    inMemory.clear();
    try {
      for (const key of Object.keys(sessionStorage)) if (key.startsWith(TOKEN_PREFIX)) sessionStorage.removeItem(key);
    } catch {
      // ignore
    }
  },
};
