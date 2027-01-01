import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, type GiftInfo } from '../src/api';
import { needsCheck, removeGoneGifts } from '../src/expiry';
import { store, type GiftRecord } from '../src/store';

const contentKey = {} as CryptoKey;
const old: GiftRecord = { giftId: 'old', role: 'recipient', token: 't', contentKey, unwrappedAt: '2026-12-24T18:00:00Z' };
const dated: GiftRecord = { ...old, giftId: 'dated', expiresAt: '2027-01-10T12:00:00Z' };
const before = Date.parse('2027-01-10T11:59:59Z');
const after = Date.parse('2027-01-10T12:00:00Z');
const answer = (expiresAt: string) => ({ expiresAt }) as GiftInfo;

describe('needsCheck', () => {
  it('asks about a gift only once it looks expired', () => {
    expect(needsCheck(dated, before)).toBe(false);
    expect(needsCheck(dated, after)).toBe(true);
  });

  it('always asks about a record without expiry', () => {
    expect(needsCheck(old, before)).toBe(true);
  });
});

describe('removeGoneGifts', () => {
  const remove = vi.spyOn(store, 'remove');
  const setExpiry = vi.spyOn(store, 'setExpiry');
  const all = vi.spyOn(store, 'all');
  const gift = vi.spyOn(api, 'gift');

  beforeEach(() => {
    remove.mockResolvedValue();
    setExpiry.mockResolvedValue();
  });
  afterEach(() => vi.resetAllMocks());

  it.each([
    [410, 'expired'],
    [404, 'not_found'],
  ])('removes a record when the server says %i %s', async (status, code) => {
    all.mockResolvedValue([dated]);
    gift.mockRejectedValue(new ApiError(status, code));
    await removeGoneGifts(after);
    expect(remove).toHaveBeenCalledExactlyOnceWith('dated');
  });

  it('keeps a live gift when the device clock runs ahead', async () => {
    all.mockResolvedValue([dated]);
    gift.mockResolvedValue(answer('2027-01-10T12:00:00Z'));
    await removeGoneGifts(after + 200 * 86400000);
    expect(remove).not.toHaveBeenCalled();
    expect(setExpiry).not.toHaveBeenCalled();
  });

  it.each([
    ['no network', new ApiError(0, 'network')],
    ['a server error', new ApiError(500, 'error')],
    ['a 404 from the proxy in front of the server', new ApiError(404, 'error')],
  ])('keeps the record on %s', async (_, error) => {
    all.mockResolvedValue([dated, old]);
    gift.mockRejectedValue(error);
    await removeGoneGifts(after);
    expect(gift).toHaveBeenCalledTimes(2);
    expect(remove).not.toHaveBeenCalled();
  });

  it('gives a record from an earlier version its real expiry', async () => {
    all.mockResolvedValue([old]);
    gift.mockResolvedValue(answer('2026-12-26T09:00:00Z'));
    await removeGoneGifts(before);
    expect(setExpiry).toHaveBeenCalledExactlyOnceWith('old', '2026-12-26T09:00:00Z');
  });

  it('asks nothing about gifts that are still fine', async () => {
    all.mockResolvedValue([dated]);
    await removeGoneGifts(before);
    expect(gift).not.toHaveBeenCalled();
  });
});
