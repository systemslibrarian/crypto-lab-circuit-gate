import { beforeAll, describe, expect, it } from 'vitest';
import { add, equal, matInfNorm, zeros } from '../lwe/matrix';
import { D_MAX, M, QUARTER_Q } from '../lwe/params';
import { seededRandom } from '../lwe/rand';
import { openRecord, sealRecord } from '../record';
import {
  decrypt,
  decryptionNoise,
  encrypt,
  keyImage,
  keygen,
  randomMessage,
  setup,
  type Ciphertext,
  type Key,
  type MasterKey,
} from './bgg';
import { boolDepth, evalBool, parseGates } from './circuit';
import { evalCt } from './eval';

const ALL_X = Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].map((b) => (i >> b) & 1));
const rng = seededRandom('bgg-tests');
let msk: MasterKey;

beforeAll(() => {
  msk = setup(rng);
});

function wrongBits(a: readonly number[], b: readonly number[]): number {
  return a.reduce((s, v, j) => s + (v === b[j] ? 0 : 1), 0);
}

describe('invariant 2: keys solve their equation and are randomised', () => {
  it('(A | B_f) R_f = D mod q, two keys for one f differ, entries within the tail bound', () => {
    const gates = parseGates(4, 'AND x1 x2; AND x3 x4; OR g1 g2');
    const k1 = keygen(msk, gates, rng);
    const k2 = keygen(msk, gates, rng);
    expect(equal(keyImage(msk.pk, k1), msk.pk.d)).toBe(true);
    expect(equal(keyImage(msk.pk, k2), msk.pk.d)).toBe(true);
    expect(equal(k1.top, k2.top)).toBe(false);
    expect(equal(k1.bottom, k2.bottom)).toBe(false);
    expect(equal(k1.bF, k2.bF)).toBe(true);
    for (const k of [k1, k2]) expect(Math.max(matInfNorm(k.top), matInfNorm(k.bottom))).toBeLessThan(12 * k.sigma);
  });
});

describe('invariant 4: authorised decrypts, unauthorised does not', () => {
  let key: Key;
  beforeAll(() => {
    key = keygen(msk, parseGates(4, 'AND x1 x2'), rng);
  });

  it('with f(x) = 0 the message comes back bit for bit', () => {
    const mu = randomMessage(rng);
    const { ct } = encrypt(msk.pk, [1, 1, 0, 1], mu, rng);
    const d = decrypt(msk.pk, key, ct);
    expect(d.refused).toBe(false);
    expect(d.bits).toEqual(mu);
  });

  it('with f(x) != 0 Dec returns ⊥ before any arithmetic', () => {
    const mu = randomMessage(rng);
    const { ct } = encrypt(msk.pk, [1, 0, 1, 1], mu, rng);
    // A ciphertext with no attribute pieces would make Eval_ct throw: a
    // refusal that returns cleanly proves no arithmetic ran.
    const hollow: Ciphertext = { ...ct, cs: [] };
    const d = decrypt(msk.pk, key, hollow);
    expect(d).toEqual({ refused: true, bits: null, v: null, cF: null });
  });

  it('forcing the arithmetic anyway gives wrong bits, and the record wrapper refuses', async () => {
    const mu = randomMessage(rng);
    const { ct } = encrypt(msk.pk, [1, 0, 1, 1], mu, rng);
    const d = decrypt(msk.pk, key, ct, { force: true });
    expect(wrongBits(d.bits!, mu)).toBeGreaterThan(M / 5);
    const rec = await sealRecord(mu, 'ward roster', 'test', new Uint8Array(12));
    expect(await openRecord(d.bits!, rec)).toBeNull();
  });
});

describe('invariant 5: the key is bound to its circuit', () => {
  it('a key for f applied to c_g, for an attacker-chosen g with g(x) = 0, fails', () => {
    const f = parseGates(4, 'AND x1 x2');
    const g = parseGates(4, 'AND x3 x4');
    const key = keygen(msk, f, rng);
    const x = [0, 0, 1, 1]; // P_f(x) = 0, P_g(x) = 1, so g's f-value is 0
    expect(evalBool(4, g, x)).toBe(1);
    const mu = randomMessage(rng);
    const { ct } = encrypt(msk.pk, x, mu, rng);
    const gKey = keygen(msk, g, rng);
    expect(equal(gKey.bF, key.bF)).toBe(false);
    const cG = evalCt(gKey.circuit, x, msk.pk.bs, ct.cs).cs[gKey.circuit.output]!;
    const d = decrypt(msk.pk, key, ct, { force: true, cF: cG });
    expect(wrongBits(d.bits!, mu)).toBeGreaterThan(M / 5);
    // The right key for g, on the same pieces, works.
    expect(decrypt(msk.pk, gKey, ct).bits).toEqual(mu);
  });
});

describe('invariant 6: two collusion attempts fail', () => {
  it('neither swapping nor summing two unauthorised keys decrypts', () => {
    const k1 = keygen(msk, parseGates(4, 'AND x1 x2'), rng);
    const k2 = keygen(msk, parseGates(4, 'AND x3 x4'), rng);
    const x = [1, 0, 1, 0]; // neither policy holds
    const mu = randomMessage(rng);
    const { ct } = encrypt(msk.pk, x, mu, rng);
    const c1 = evalCt(k1.circuit, x, msk.pk.bs, ct.cs).cs[k1.circuit.output]!;
    const c2 = evalCt(k2.circuit, x, msk.pk.bs, ct.cs).cs[k2.circuit.output]!;
    // Attempt 1: k1 on c_f2, and k2 on c_f1.
    expect(wrongBits(decrypt(msk.pk, k1, ct, { force: true, cF: c2 }).bits!, mu)).toBeGreaterThan(M / 5);
    expect(wrongBits(decrypt(msk.pk, k2, ct, { force: true, cF: c1 }).bits!, mu)).toBeGreaterThan(M / 5);
    // Attempt 2: the sum of the two keys, on c_f1 + c_f2.
    const sum: Key = { ...k1, top: add(k1.top, k2.top), bottom: add(k1.bottom, k2.bottom) };
    const cSum = c1.map((v, j) => (v + c2[j]!) % 2 ** 26);
    expect(wrongBits(decrypt(msk.pk, sum, ct, { force: true, cF: cSum }).bits!, mu)).toBeGreaterThan(M / 5);
  });
});

/**
 * The worst-case ladder: each XOR takes the deeper wire as its second input,
 * whose noise the multiplication multiplies by R = G^-1(-B_a).
 */
const LADDER = ['XOR x1 x2', 'XOR x1 x2; XOR x3 g1', 'XOR x1 x2; XOR x3 g1; XOR x4 g2'];

function authorisedRuns(gates: ReturnType<typeof parseGates>, seed: string) {
  const r = seededRandom(seed);
  const key = keygen(msk, gates, r);
  const out: { ok: boolean; noise: number }[] = [];
  for (const x of ALL_X) {
    if (evalBool(4, gates, x) !== 1) continue;
    const mu = randomMessage(r);
    const { ct } = encrypt(msk.pk, x, mu, r);
    const d = decrypt(msk.pk, key, ct);
    out.push({ ok: wrongBits(d.bits!, mu) === 0, noise: decryptionNoise(d.v!, mu) });
  }
  return out;
}

describe('invariant 7: the depth budget (seeded)', () => {
  it(`D_MAX is ${D_MAX}`, () => expect(D_MAX).toBe(2));
  for (const [i, src] of LADDER.entries()) {
    const gates = parseGates(4, src);
    const depth = boolDepth(4, gates);
    it(`ladder depth ${depth}: ${depth <= D_MAX ? 'every authorised x decrypts, noise under q/4' : 'the noise passes q/4 and decryption errs'}`, () => {
      expect(depth).toBe(i + 1);
      const runs = authorisedRuns(gates, `ladder-${depth}`);
      expect(runs.length).toBe(8);
      if (depth <= D_MAX) {
        for (const r of runs) {
          expect(r.ok).toBe(true);
          expect(r.noise).toBeLessThan(QUARTER_Q);
        }
      } else {
        const over = runs.filter((r) => r.noise >= QUARTER_Q);
        expect(over.length).toBeGreaterThanOrEqual(6);
        for (const r of over) expect(r.ok).toBe(false);
      }
    });
  }
  it('every fixture circuit of depth <= D_MAX decrypts every authorised x', () => {
    for (const src of ['NOT x1', 'AND x1 x2', 'AND x1 x2; AND x3 x4; OR g1 g2', 'XOR x1 x2; XOR x3 x4; XOR g1 g2']) {
      const gates = parseGates(4, src);
      expect(boolDepth(4, gates)).toBeLessThanOrEqual(D_MAX);
      for (const r of authorisedRuns(gates, `fixture-${src}`)) expect(r.ok, src).toBe(true);
    }
  });
});

describe('invariant 8: key size does not depend on the circuit', () => {
  it('R_f is 2m x m for a NOT and for a depth-3 circuit', () => {
    for (const src of ['NOT x1', 'XOR x1 x2; XOR x3 g1; XOR x4 g2; AND g3 x1']) {
      const k = keygen(msk, parseGates(4, src), rng);
      expect(k.top.rows + k.bottom.rows).toBe(2 * M);
      expect(k.top.cols).toBe(M);
      expect(k.bottom.cols).toBe(M);
    }
  });
});

describe('edge cases', () => {
  it('refuses a non-Boolean attribute and a wrong attribute count', () => {
    const mu = randomMessage(rng);
    expect(() => encrypt(msk.pk, [2, 0, 0, 0], mu, rng)).toThrow(/takes 0 or 1/);
    expect(() => encrypt(msk.pk, [1, 0, 0], mu, rng)).toThrow(/3 attribute values/);
  });
  it('the empty circuit ("everyone") decrypts every x', () => {
    const key = keygen(msk, [], rng);
    expect(equal(key.bF, zeros(key.bF.rows, key.bF.cols))).toBe(true);
    for (const x of [ALL_X[0]!, ALL_X[15]!]) {
      const mu = randomMessage(rng);
      expect(decrypt(msk.pk, key, encrypt(msk.pk, x, mu, rng).ct).bits).toEqual(mu);
    }
  });
  it('a constant-0 policy ("no one") refuses every x', () => {
    const key = keygen(msk, parseGates(4, 'XOR x1 x1'), rng);
    for (const x of ALL_X) expect(decrypt(msk.pk, key, encrypt(msk.pk, x, randomMessage(rng), rng).ct).refused).toBe(true);
  });
});
