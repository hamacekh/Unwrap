import { describe, expect, it } from 'vitest';
import {
  DecryptError,
  LINK_SECRET_BYTES,
  SALT_BYTES,
  deriveKeys,
  fromBase64Url,
  openBlob,
  openJson,
  randomBytes,
  sealBlob,
  sealJson,
  toBase64Url,
} from '../src/crypto';

const secret = () => randomBytes(LINK_SECRET_BYTES);
const salt = () => randomBytes(SALT_BYTES);
const bytes = (text: string) => new TextEncoder().encode(text);

describe('base64url', () => {
  it('round-trips arbitrary bytes and uses no padding', () => {
    const data = randomBytes(40);
    const text = toBase64Url(data);
    expect(text).not.toMatch(/[+/=]/);
    expect(fromBase64Url(text)).toEqual(data);
  });

  it('makes a 22-character link secret', () => {
    expect(toBase64Url(secret())).toHaveLength(22);
  });

  it('rejects characters outside the alphabet', () => {
    expect(() => fromBase64Url('abc$')).toThrow();
  });
});

describe('gift keys and blobs', () => {
  it('round-trips a blob without a password', async () => {
    const s = secret();
    const sa = salt();
    const sender = await deriveKeys(s, sa);
    const sealed = await sealBlob(sender.contentKey, 'file-0', bytes('ticket'));
    const recipient = await deriveKeys(s, sa);
    expect(new TextDecoder().decode(await openBlob(recipient.contentKey, 'file-0', sealed))).toBe('ticket');
    expect(recipient.unwrapProof).toEqual(sender.unwrapProof);
  });

  it('round-trips JSON with a password, normalising it to NFC', async () => {
    const s = secret();
    const sa = salt();
    const sender = await deriveKeys(s, sa, 'Vánoce');
    const sealed = await sealJson(sender.contentKey, 'manifest', { message: 'Ahoj', files: [] });
    // Same word typed as decomposed Unicode (a + combining acute) must still work.
    const recipient = await deriveKeys(s, sa, 'Vánoce');
    expect(await openJson(recipient.contentKey, 'manifest', sealed)).toEqual({ message: 'Ahoj', files: [] });
  });

  it('fails with a wrong password and gives a different unwrap proof', async () => {
    const s = secret();
    const sa = salt();
    const sender = await deriveKeys(s, sa, 'správné');
    const sealed = await sealBlob(sender.contentKey, 'manifest', bytes('{}'));
    const wrong = await deriveKeys(s, sa, 'špatné');
    await expect(openBlob(wrong.contentKey, 'manifest', sealed)).rejects.toBeInstanceOf(DecryptError);
    expect(wrong.unwrapProof).not.toEqual(sender.unwrapProof);
  });

  it('opens the envelope with the link alone, even when a password is set', async () => {
    const s = secret();
    const sa = salt();
    const sender = await deriveKeys(s, sa, 'heslo');
    const sealed = await sealJson(sender.envelopeKey, 'envelope', { to: 'A', from: 'B' });
    const linkOnly = await deriveKeys(s, sa);
    expect(await openJson(linkOnly.envelopeKey, 'envelope', sealed)).toEqual({ to: 'A', from: 'B' });
    await expect(openBlob(linkOnly.contentKey, 'envelope', sealed)).rejects.toBeInstanceOf(DecryptError);
  });

  it('rejects a tampered blob', async () => {
    const keys = await deriveKeys(secret(), salt());
    const sealed = await sealBlob(keys.contentKey, 'file-0', bytes('data'));
    sealed[sealed.length - 1] ^= 1;
    await expect(openBlob(keys.contentKey, 'file-0', sealed)).rejects.toBeInstanceOf(DecryptError);
  });

  it('rejects a blob opened under another name', async () => {
    const keys = await deriveKeys(secret(), salt());
    const sealed = await sealBlob(keys.contentKey, 'file-0', bytes('data'));
    await expect(openBlob(keys.contentKey, 'file-1', sealed)).rejects.toBeInstanceOf(DecryptError);
  });

  it('rejects an unknown format version', async () => {
    const keys = await deriveKeys(secret(), salt());
    const sealed = await sealBlob(keys.contentKey, 'file-0', bytes('data'));
    sealed[0] = 99;
    await expect(openBlob(keys.contentKey, 'file-0', sealed)).rejects.toBeInstanceOf(DecryptError);
  });

  it('uses a fresh IV for every blob', async () => {
    const keys = await deriveKeys(secret(), salt());
    const a = await sealBlob(keys.contentKey, 'file-0', bytes('same'));
    const b = await sealBlob(keys.contentKey, 'file-0', bytes('same'));
    expect(a).not.toEqual(b);
  });

  it('checks input sizes', async () => {
    await expect(deriveKeys(randomBytes(8), salt())).rejects.toThrow();
    await expect(deriveKeys(secret(), randomBytes(8))).rejects.toThrow();
  });
});
