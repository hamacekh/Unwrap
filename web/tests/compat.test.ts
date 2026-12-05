// Gifts made by earlier versions must still decrypt with today's code (see compat/README.md).
// Each set under compat/ is what the server stored for real gifts, plus their links and passwords.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Bytes, deriveKeys, fromBase64Url, openBlob, openJson, sha256, toBase64Url } from '../src/crypto';

interface FrozenGift {
  case: string;
  giftId: string;
  link: string;
  deleteLink: string;
  password: string | null;
  proof: string;
  expect: {
    envelope: Record<string, string>;
    message: string;
    files: { name: string; size: number; sha256: string }[];
  };
}

const COMPAT = resolve(import.meta.dirname, '..', '..', 'compat');
const sets = readdirSync(COMPAT).filter((name) => existsSync(join(COMPAT, name, 'gifts.json')));

const hex = (bytes: Bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

describe('frozen gifts', () => {
  it('has at least one set', () => {
    expect(sets.length).toBeGreaterThan(0);
  });

  for (const set of sets) {
    const { gifts } = JSON.parse(readFileSync(join(COMPAT, set, 'gifts.json'), 'utf8')) as { gifts: FrozenGift[] };
    for (const gift of gifts) {
      it(`${set}/${gift.case} still decrypts`, { timeout: 30_000 }, async () => {
        const stored = (name: string): Bytes =>
          new Uint8Array(readFileSync(join(COMPAT, set, 'bucket', 'gifts', gift.giftId, name)));
        const meta = JSON.parse(new TextDecoder().decode(stored('meta.json'))) as { salt: string; proofHash: string };

        // Links people hold: /g/<id>#<secret>, and /g/<id>/delete#<secret>.<token>.
        const [path, secretText] = gift.link.split('#');
        expect(path).toBe(`/g/${gift.giftId}`);
        expect(gift.deleteLink.split('#')[1]!.split('.')[0]).toBe(secretText);
        const keys = await deriveKeys(fromBase64Url(secretText!), fromBase64Url(meta.salt), gift.password ?? undefined);

        // Same proof as the browser sent then, and it matches what the server keeps.
        expect(toBase64Url(keys.unwrapProof)).toBe(gift.proof);
        expect(toBase64Url(await sha256(keys.unwrapProof))).toBe(meta.proofHash);
        if (gift.password && gift.password !== gift.password.normalize('NFD')) {
          // Some keyboards type "Š" as S + combining caron; it must still be the same password.
          const decomposed = await deriveKeys(fromBase64Url(secretText!), fromBase64Url(meta.salt), gift.password.normalize('NFD'));
          expect(toBase64Url(decomposed.unwrapProof)).toBe(gift.proof);
        }

        const envelope = await openJson<Record<string, unknown>>(keys.envelopeKey, 'envelope', stored('envelope.bin'));
        expect(envelope).toMatchObject(gift.expect.envelope);

        const manifest = await openJson<{ message?: string; files: { name: string; size: number }[] }>(
          keys.contentKey,
          'manifest',
          stored('manifest.bin'),
        );
        expect(manifest.message ?? '').toBe(gift.expect.message);
        expect(manifest.files.map(({ name, size }) => ({ name, size }))).toEqual(
          gift.expect.files.map(({ name, size }) => ({ name, size })),
        );
        for (const [index, file] of gift.expect.files.entries()) {
          const plaintext = await openBlob(keys.contentKey, `file-${index}`, stored(`file-${index}.bin`));
          expect(hex(await sha256(plaintext))).toBe(file.sha256);
        }
      });
    }
  }
});
