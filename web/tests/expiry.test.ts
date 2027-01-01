import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, type GiftInfo, type PublicConfig } from '../src/api';
import { removeGoneGifts } from '../src/expiry';
import { store, type GiftRecord } from '../src/store';

const contentKey = {} as CryptoKey;
const old: GiftRecord = { giftId: 'old', role: 'recipient', token: 't', contentKey, unwrappedAt: '2026-12-24T18:00:00Z' };
const dated: GiftRecord = { ...old, giftId: 'dated', expiresAt: '2027-01-10T12:00:00Z' };
const BEFORE = '2027-01-10T11:59:59Z';
const AFTER = '2027-01-10T12:00:00Z';

describe('removeGoneGifts', () => {
  const all = vi.spyOn(store, 'all');
  const remove = vi.spyOn(store, 'remove');
  const setExpiry = vi.spyOn(store, 'setExpiry');
  const config = vi.spyOn(api, 'config');
  const gift = vi.spyOn(api, 'gift');
  const serverTime = (time: string) => config.mockResolvedValue({ serverTime: time } as PublicConfig);

  beforeEach(() => {
    remove.mockResolvedValue();
    setExpiry.mockResolvedValue();
  });
  afterEach(() => {
    vi.resetAllMocks();
    vi.useRealTimers();
  });

  it.each([
    ['ahead', '2030-01-01T00:00:00Z'],
    ['behind', '2020-01-01T00:00:00Z'],
  ])('goes by the server’s time when the device clock is %s', async (_, device) => {
    vi.useFakeTimers({ now: Date.parse(device), toFake: ['Date'] });
    all.mockResolvedValue([dated]);
    serverTime(BEFORE);
    await removeGoneGifts();
    expect(remove).not.toHaveBeenCalled();
    serverTime(AFTER);
    await removeGoneGifts();
    expect(remove).toHaveBeenCalledExactlyOnceWith('dated');
  });

  it('doesn’t tell the server which gifts it remembers', async () => {
    all.mockResolvedValue([dated]);
    serverTime(AFTER);
    await removeGoneGifts();
    expect(gift).not.toHaveBeenCalled();
  });

  it('asks nothing when nothing is remembered', async () => {
    all.mockResolvedValue([]);
    await removeGoneGifts();
    expect(config).not.toHaveBeenCalled();
  });

  it('keeps everything when the server’s time is unknown', async () => {
    all.mockResolvedValue([dated, old]);
    config.mockRejectedValue(new ApiError(0, 'network'));
    await removeGoneGifts();
    serverTime('');
    gift.mockRejectedValue(new ApiError(0, 'network'));
    await removeGoneGifts();
    expect(remove).not.toHaveBeenCalled();
  });

  describe('a record from an earlier version', () => {
    beforeEach(() => {
      all.mockResolvedValue([old]);
      serverTime(BEFORE);
    });

    it('gets its real expiry', async () => {
      gift.mockResolvedValue({ expiresAt: '2027-02-01T09:00:00Z' } as GiftInfo);
      await removeGoneGifts();
      expect(setExpiry).toHaveBeenCalledExactlyOnceWith('old', '2027-02-01T09:00:00Z');
      expect(remove).not.toHaveBeenCalled();
    });

    it.each([
      [410, 'expired'],
      [404, 'not_found'],
    ])('goes when the server says %i %s', async (status, code) => {
      gift.mockRejectedValue(new ApiError(status, code));
      await removeGoneGifts();
      expect(remove).toHaveBeenCalledExactlyOnceWith('old');
    });

    it.each([
      ['a server error', new ApiError(500, 'error')],
      ['a 404 from the proxy in front of the server', new ApiError(404, 'error')],
    ])('stays on %s', async (_, error) => {
      gift.mockRejectedValue(error);
      await removeGoneGifts();
      expect(remove).not.toHaveBeenCalled();
    });
  });
});
