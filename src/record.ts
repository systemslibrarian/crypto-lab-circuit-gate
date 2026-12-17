/**
 * The record wrapper.
 *
 * BGG+14 encrypts a message mu of m bits. To carry a record, the lab encrypts
 * a fresh random mu, and HKDF-SHA-256 turns mu's m/8 bytes into an AES-256-GCM
 * key that seals the record. A decryption that gets any bit of mu wrong derives
 * a different key, and the GCM tag refuses. This wrapper is the lab's own
 * adaptation: no theorem covers it, and there is no CCA claim.
 */
export const HKDF_INFO = 'crypto-lab-circuit-gate/BGG14-ABE/AES-256-GCM/v1';
export const HKDF_SALT = 'crypto-lab-circuit-gate/BGG14-ABE/salt/v1';

const enc = new TextEncoder();
const dec = new TextDecoder();

export function bitsToBytes(bits: readonly number[]): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits.length / 8));
  bits.forEach((b, j) => {
    if (b) out[j >> 3]! |= 1 << (j & 7);
  });
  return out;
}

export async function hkdfSha256(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  lengthBytes: number,
): Promise<Uint8Array> {
  const base = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource },
    base,
    lengthBytes * 8,
  );
  return new Uint8Array(bits);
}

export async function aesGcmSeal(
  key: Uint8Array,
  nonce: Uint8Array,
  aad: Uint8Array,
  plaintext: Uint8Array,
): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, 'AES-GCM', false, ['encrypt']);
  const out = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
    k,
    plaintext as BufferSource,
  );
  return new Uint8Array(out);
}

export async function aesGcmOpen(
  key: Uint8Array,
  nonce: Uint8Array,
  aad: Uint8Array,
  sealed: Uint8Array,
): Promise<Uint8Array | null> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, 'AES-GCM', false, ['decrypt']);
  try {
    const out = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
      k,
      sealed as BufferSource,
    );
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

export async function deriveRecordKey(mu: readonly number[]): Promise<Uint8Array> {
  return hkdfSha256(bitsToBytes(mu), enc.encode(HKDF_SALT), enc.encode(HKDF_INFO), 32);
}

export interface SealedRecord {
  readonly nonce: Uint8Array;
  readonly body: Uint8Array;
  readonly context: string;
}

export async function sealRecord(mu: readonly number[], text: string, context: string, nonce: Uint8Array): Promise<SealedRecord> {
  const key = await deriveRecordKey(mu);
  return { nonce, body: await aesGcmSeal(key, nonce, enc.encode(context), enc.encode(text)), context };
}

/** null means the tag failed: the recovered bits are not mu. */
export async function openRecord(recovered: readonly number[], rec: SealedRecord): Promise<string | null> {
  const key = await deriveRecordKey(recovered);
  const out = await aesGcmOpen(key, rec.nonce, enc.encode(rec.context), rec.body);
  return out === null ? null : dec.decode(out);
}
