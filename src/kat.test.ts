/**
 * Known-answer tests for the two primitives the lab composes but does not
 * write: HKDF-SHA-256 (RFC 5869 Appendix A.1-A.3; A.2 is multi-block) and
 * AES-256-GCM (Wycheproof aes_gcm_test.json, C2SP/wycheproof commit
 * cb2308fa39a7451e03405ef4796d62dc9924d82d, two vectors longer than a block).
 *
 * BGG+14 itself has no published test vectors. Its correctness evidence is
 * the equation checks in src/lwe/*.test.ts and src/abe/*.test.ts and the
 * independent Python model in python/tests/test_model.py.
 */
import { describe, expect, it } from 'vitest';
import { aesGcmOpen, aesGcmSeal, hkdfSha256, openRecord, sealRecord } from './record';

function fromHex(h: string): Uint8Array {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(2 * i, 2 * i + 2), 16);
  return out;
}
function toHex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

const RFC5869 = [
  {
    name: 'A.1 basic',
    ikm: '0b'.repeat(22),
    salt: '000102030405060708090a0b0c',
    info: 'f0f1f2f3f4f5f6f7f8f9',
    len: 42,
    okm: '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865',
  },
  {
    name: 'A.2 longer inputs and outputs',
    ikm: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f404142434445464748494a4b4c4d4e4f',
    salt: '606162636465666768696a6b6c6d6e6f707172737475767778797a7b7c7d7e7f808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9fa0a1a2a3a4a5a6a7a8a9aaabacadaeaf',
    info: 'b0b1b2b3b4b5b6b7b8b9babbbcbdbebfc0c1c2c3c4c5c6c7c8c9cacbcccdcecfd0d1d2d3d4d5d6d7d8d9dadbdcdddedfe0e1e2e3e4e5e6e7e8e9eaebecedeeeff0f1f2f3f4f5f6f7f8f9fafbfcfdfeff',
    len: 82,
    okm: 'b11e398dc80327a1c8e7f78c596a49344f012eda2d4efad8a050cc4c19afa97c59045a99cac7827271cb41c65e590e09da3275600c2f09b8367793a9aca3db71cc30c58179ec3e87c14c01d5c1f3434f1d87',
  },
  {
    name: 'A.3 zero-length salt and info',
    ikm: '0b'.repeat(22),
    salt: '',
    info: '',
    len: 42,
    okm: '8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8',
  },
];

describe('RFC 5869 Appendix A: HKDF-SHA-256', () => {
  for (const v of RFC5869) {
    it(`reproduces ${v.name}`, async () => {
      const okm = await hkdfSha256(fromHex(v.ikm), fromHex(v.salt), fromHex(v.info), v.len);
      expect(toHex(okm)).toBe(v.okm);
    });
  }
});

const WYCHEPROOF = [
  { tcId: 91, key: '92ace3e348cd821092cd921aa3546374299ab46209691bc28b8752d17f123c20', iv: '00112233445566778899aabb', aad: '00000000ffffffff', msg: '00010203040506070809', ct: 'e27abdd2d2a53d2f136b', tag: '9a4a2579529301bcfb71c78d4060f52c' },
  { tcId: 104, key: '6efca98126918ab564d88c6bec02e8998b2be50e3f906ff9adfdd185f373e756', iv: '4abd6cfc83bd06b11efaa2a7', aad: '', msg: 'bbec79c086d41e602d090f7e40494d6bf3faa1dc6df0ab8a88ea5d35d426b248c2ad880351e223f6170d37cc9655e10459e59cbd6d1c092ed31d72ccc7af20', ct: '97b4c73a4d8b5b21bc4b50dbb70dfa77b1a7bf0bbe7cf16ecf5bb60ba8070acc5740780435ed145a62a613dd9881b721168fbb3f5af385ee5d4f856cf93cba', tag: '27ac8c4010d8e81b7051ceb06b30fe2d' },
  { tcId: 106, key: '81b6b27e5ed90ab99fe6756d4cb41e3f07269687f5afabdb426e29096b5e4466', iv: '13e727486031cca21f733375', aad: '', msg: '9a95a23cfb1e35d89a7597570df0fb0efcbb7429f53bebcbbfa49fa247b251a8508ad497066855d08688576188e4ffb12d1d084dcabec3d57806daf215dcc97edd', ct: '7ede7368bca3c93d9f1d7f7750d6e44b1cb92c30e3c9834b0b69efd2470911644ae6f6d75715e13aea8781f8da611a13ac6364c406c1a715b7e97acb22b6e6156e', tag: '74e20a93802f43407c8989a37f013802' },
];

describe('Wycheproof: AES-256-GCM (96-bit IV, 128-bit tag)', () => {
  for (const v of WYCHEPROOF) {
    it(`seals tcId ${v.tcId} (${v.msg.length / 2}-byte message)`, async () => {
      const out = await aesGcmSeal(fromHex(v.key), fromHex(v.iv), fromHex(v.aad), fromHex(v.msg));
      expect(toHex(out)).toBe(v.ct + v.tag);
    });
    it(`opens tcId ${v.tcId}, and refuses it with one tag bit flipped`, async () => {
      const sealed = fromHex(v.ct + v.tag);
      const opened = await aesGcmOpen(fromHex(v.key), fromHex(v.iv), fromHex(v.aad), sealed);
      expect(opened && toHex(opened)).toBe(v.msg);
      sealed[sealed.length - 1] ^= 1;
      expect(await aesGcmOpen(fromHex(v.key), fromHex(v.iv), fromHex(v.aad), sealed)).toBeNull();
    });
  }
  it('at least one vector is longer than one AES block', () => {
    expect(WYCHEPROOF.some((v) => v.msg.length / 2 > 16)).toBe(true);
  });
});

describe('the record wrapper', () => {
  it('opens with the same bits and refuses one flipped bit', async () => {
    const mu = Array.from({ length: 112 }, (_, j) => (j * 7) % 3 === 0 ? 1 : 0);
    const rec = await sealRecord(mu, 'clinic schedule', 'ctx', new Uint8Array(12));
    expect(await openRecord(mu, rec)).toBe('clinic schedule');
    const wrong = [...mu];
    wrong[57] ^= 1;
    expect(await openRecord(wrong, rec)).toBeNull();
  });
});
