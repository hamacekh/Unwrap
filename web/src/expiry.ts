// Removes what this browser remembers about gifts that no longer exist.

import { api, isGoneError } from './api';
import { store, type GiftRecord } from './store';

/** True if the gift may be gone: it looks expired, or the record comes from a version that didn't store expiry. */
export function needsCheck(record: GiftRecord, now: number): boolean {
  return !record.expiresAt || now >= Date.parse(record.expiresAt);
}

/**
 * Runs on every page. The device clock only picks which records to ask about; the server decides. A
 * clock that runs ahead must not cost the sender their delete link or the recipient their unwrap.
 * When the server can't be reached, the record stays and the next visit asks again.
 */
export async function removeGoneGifts(now = Date.now()): Promise<void> {
  for (const record of await store.all()) {
    if (!needsCheck(record, now)) continue;
    try {
      const { expiresAt } = await api.gift(record.giftId);
      if (expiresAt !== record.expiresAt) await store.setExpiry(record.giftId, expiresAt);
    } catch (error) {
      if (isGoneError(error)) await store.remove(record.giftId);
    }
  }
}
