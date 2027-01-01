// Removes what this browser remembers about gifts that no longer exist.

import { api, isGoneError } from './api';
import { store } from './store';

/**
 * Runs on every page. Time comes from the server, never from the device: a clock that runs ahead would
 * cost the sender their delete link or the recipient their unwrap, and one that runs behind would keep
 * keys of dead gifts. Asking for the time tells the server nothing about which gifts are remembered.
 * Without an answer, records stay and the next visit tries again.
 */
export async function removeGoneGifts(): Promise<void> {
  const records = await store.all();
  if (!records.length) return;
  let now: number;
  try {
    now = Date.parse((await api.config()).serverTime);
  } catch {
    return;
  }
  for (const record of records) {
    let expiresAt = record.expiresAt;
    if (!expiresAt) {
      // Written by a version that didn't store expiry: ask for it, once.
      try {
        expiresAt = (await api.gift(record.giftId)).expiresAt;
        await store.setExpiry(record.giftId, expiresAt);
      } catch (error) {
        if (isGoneError(error)) await store.remove(record.giftId);
        continue;
      }
    }
    if (now >= Date.parse(expiresAt)) await store.remove(record.giftId);
  }
}
