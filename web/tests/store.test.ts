import { describe, expect, it } from 'vitest';
import { isExpired, type GiftRecord } from '../src/store';

const contentKey = {} as CryptoKey;
const recipient: GiftRecord = { giftId: 'a', role: 'recipient', token: 't', contentKey, unwrappedAt: '2026-12-24T18:00:00Z' };
const at = (iso: string) => Date.parse(iso);

describe('isExpired', () => {
  it('follows the gift’s own expiry', () => {
    const record = { ...recipient, expiresAt: '2027-01-10T12:00:00Z' };
    expect(isExpired(record, at('2027-01-10T11:59:59Z'))).toBe(false);
    expect(isExpired(record, at('2027-01-10T12:00:00Z'))).toBe(true);
  });

  it('keeps a record from an earlier version for as long as its gift could live', () => {
    expect(isExpired(recipient, at('2027-03-24T17:59:59Z'))).toBe(false);
    expect(isExpired(recipient, at('2027-03-24T18:00:00Z'))).toBe(true);
  });
});
