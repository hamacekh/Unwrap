// End-to-end encryption for gifts. Everything here runs in the browser (and in Node for tests)
// through WebCrypto; nothing in this file talks to the server.
//
// Keys (see the spec, "Encryption and link format"):
//   pwKey       = PBKDF2-SHA256(NFC(password), salt, 600 000 iterations, 32 bytes)   -- empty without a password
//   envelopeKey = HKDF-SHA256(linkSecret,          salt, "rozbal/v1/envelope")
//   contentKey  = HKDF-SHA256(linkSecret || pwKey, salt, "rozbal/v1/content")
//   unwrapProof = HKDF-SHA256(linkSecret || pwKey, salt, "rozbal/v1/unwrap-proof")  -- the server stores SHA-256 of it
//
// A sealed blob is: version byte (1) || IV (12 bytes) || AES-256-GCM ciphertext with tag.
// The additional authenticated data is "rozbal/v1/<blob name>", so blobs can't be swapped.

/** Bytes backed by a plain ArrayBuffer, which is what WebCrypto accepts. */
export type Bytes = Uint8Array<ArrayBuffer>;

export const FORMAT_VERSION = 1;
export const LINK_SECRET_BYTES = 16;
export const SALT_BYTES = 16;
export const PBKDF2_ITERATIONS = 600_000;
const IV_BYTES = 12;

export type BlobName = 'envelope' | 'manifest' | `file-${number}`;

export interface GiftKeys {
  envelopeKey: CryptoKey;
  contentKey: CryptoKey;
  /** Sent to the server on unwrap; the server only keeps its SHA-256. */
  unwrapProof: Bytes;
}

export class DecryptError extends Error {
  constructor(message = 'Decryption failed') {
    super(message);
    this.name = 'DecryptError';
  }
}

const encoder = new TextEncoder();
const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

export function randomBytes(length: number): Bytes {
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

export function concatBytes(...parts: Bytes[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function toBase64Url(bytes: Bytes): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Bytes {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('Invalid base64url');
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function passwordKey(password: string, salt: Bytes): Promise<Bytes> {
  const material = await subtle().importKey('raw', encoder.encode(password.normalize('NFC')), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await subtle().deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
    material,
    256,
  );
  return new Uint8Array(bits);
}

async function hkdfMaterial(ikm: Bytes): Promise<CryptoKey> {
  return subtle().importKey('raw', ikm, 'HKDF', false, ['deriveKey', 'deriveBits']);
}

function hkdfParams(salt: Bytes, info: string): HkdfParams {
  return { name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode(info) };
}

async function aesKey(material: CryptoKey, salt: Bytes, info: string): Promise<CryptoKey> {
  // Non-extractable: page scripts can use the key, but never read its bytes. It can still be
  // stored in IndexedDB, which is how a browser remembers a gift it has unwrapped.
  return subtle().deriveKey(hkdfParams(salt, info), material, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

/** Derives every key a gift needs. `password` is optional; an empty string counts as no password. */
export async function deriveKeys(linkSecret: Bytes, salt: Bytes, password?: string): Promise<GiftKeys> {
  if (linkSecret.length !== LINK_SECRET_BYTES) throw new Error('Link secret must be 16 bytes');
  if (salt.length !== SALT_BYTES) throw new Error('Salt must be 16 bytes');
  const pw = password ? await passwordKey(password, salt) : new Uint8Array(0);
  const envelopeMaterial = await hkdfMaterial(linkSecret);
  const contentMaterial = await hkdfMaterial(concatBytes(linkSecret, pw));
  const [envelopeKey, contentKey, proofBits] = await Promise.all([
    aesKey(envelopeMaterial, salt, 'rozbal/v1/envelope'),
    aesKey(contentMaterial, salt, 'rozbal/v1/content'),
    subtle().deriveBits(hkdfParams(salt, 'rozbal/v1/unwrap-proof'), contentMaterial, 256),
  ]);
  return { envelopeKey, contentKey, unwrapProof: new Uint8Array(proofBits) };
}

export async function sha256(bytes: Bytes): Promise<Bytes> {
  return new Uint8Array(await subtle().digest('SHA-256', bytes));
}

function aad(name: BlobName): Bytes {
  return encoder.encode(`rozbal/v${FORMAT_VERSION}/${name}`);
}

export async function sealBlob(key: CryptoKey, name: BlobName, plaintext: Bytes): Promise<Bytes> {
  const iv = randomBytes(IV_BYTES);
  const ciphertext = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad(name) }, key, plaintext);
  return concatBytes(Uint8Array.of(FORMAT_VERSION), iv, new Uint8Array(ciphertext));
}

export async function openBlob(key: CryptoKey, name: BlobName, sealed: Bytes): Promise<Bytes> {
  if (sealed.length < 1 + IV_BYTES + 16 || sealed[0] !== FORMAT_VERSION) throw new DecryptError('Unknown blob format');
  const iv = sealed.subarray(1, 1 + IV_BYTES);
  try {
    const plaintext = await subtle().decrypt(
      { name: 'AES-GCM', iv, additionalData: aad(name) },
      key,
      sealed.subarray(1 + IV_BYTES),
    );
    return new Uint8Array(plaintext);
  } catch {
    throw new DecryptError();
  }
}

export async function sealJson(key: CryptoKey, name: BlobName, value: unknown): Promise<Bytes> {
  return sealBlob(key, name, encoder.encode(JSON.stringify(value)));
}

export async function openJson<T>(key: CryptoKey, name: BlobName, sealed: Bytes): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await openBlob(key, name, sealed))) as T;
}
