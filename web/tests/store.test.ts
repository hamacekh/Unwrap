import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetCount, store, tabTokens, type GiftRecord } from '../src/store';

const contentKey = {} as CryptoKey;
const mine: GiftRecord = { giftId: 'g', role: 'recipient', token: 'mine', contentKey, unwrappedAt: '2027-01-01T10:00:00Z' };
const theirs: GiftRecord = { ...mine, token: 'theirs' };
const sender: GiftRecord = {
  giftId: 'g',
  role: 'owner',
  deleteToken: 'delete',
  contentKey,
  giftLink: '',
  deleteLink: '',
  hasPassword: false,
  createdAt: '2027-01-01T10:00:00Z',
};

describe('store.remember', () => {
  let saved: GiftRecord | undefined;
  /** Stands in for the database; `after` runs once the first write is done. */
  const database = (after: () => void = () => undefined) => {
    let writes = 0;
    return vi.spyOn(store, 'update').mockImplementation((_, change) => {
      const next = change(saved);
      if (next !== undefined) saved = next ?? undefined;
      if (++writes === 1) after();
      return Promise.resolve(true);
    });
  };
  afterEach(() => {
    vi.restoreAllMocks();
    saved = undefined;
  });

  it('drops a gift when all were forgotten before the write', async () => {
    database();
    const since = forgetCount();
    await store.forgetAll();
    expect(await store.remember(mine, since)).toBe(false);
    expect(saved).toBeUndefined();
  });

  it('drops a gift when all were forgotten during the write', async () => {
    database(() => void store.forgetAll());
    expect(await store.remember(mine, forgetCount())).toBe(false);
    expect(saved).toBeUndefined();
  });

  it('undoes the write when the news that all were forgotten comes only after it', async () => {
    database();
    expect(await store.remember(mine, forgetCount())).toBe(true);
    expect(saved).toBe(mine);
    await store.forgetAll();
    expect(saved).toBeUndefined();
  });

  it('leaves what another tab remembered after that', async () => {
    database(() => {
      void store.forgetAll();
      saved = theirs;
    });
    await store.remember(mine, forgetCount());
    expect(saved).toBe(theirs);
  });

  it('never replaces the sender’s own record', async () => {
    saved = sender;
    database();
    await store.remember(mine, forgetCount());
    await store.forgetToken('g', 'mine');
    expect(saved).toBe(sender);
  });
});

describe('tabTokens without sessionStorage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the token for another try until it is forgotten', async () => {
    vi.stubGlobal('sessionStorage', undefined);
    tabTokens.put('g', 'token');
    expect(tabTokens.get('g')).toBe('token');
    await store.forgetAll();
    expect(tabTokens.get('g')).toBeNull();
  });
});
