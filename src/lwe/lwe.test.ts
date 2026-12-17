import { describe, expect, it } from 'vitest';
import { gadget, gInv } from './gadget';
import { add, equal, mul, mulSmall, mulVec, transpose, uniform, zeros } from './matrix';
import { LOG_Q, M, N, NK, Q } from './params';
import { seededRandom } from './rand';
import { gadgetUnpadded, samplePre, sampleG, trapdoorMatrix, trapGen } from './trapdoor';

/*
 * Expected values are written from the definitions: G has 2^i in row r,
 * column r*k + i; G^-1 is binary; T = [R; I] satisfies A T = G (MP12 §5.2).
 */
describe('parameters and exact arithmetic', () => {
  it('q = 2^26, so a product of two entries stays below 2^52 and a multiply-add below 2^53', () => {
    expect(Q).toBe(2 ** 26);
    expect((Q - 1) * (Q - 1) + (Q - 1)).toBeLessThan(2 ** 53);
    expect(Number.isSafeInteger((Q - 1) * (Q - 1) + (Q - 1))).toBe(true);
  });
  it('m = mbar + nk and the gadget is n x nk inside an n x m matrix', () => {
    expect(NK).toBe(N * LOG_Q);
    expect(gadget().rows).toBe(N);
    expect(gadget().cols).toBe(M);
  });
});

describe('invariant 1: the gadget identity', () => {
  const rng = seededRandom('gadget');
  it('G has 2^i in row r, column r*k + i, and nothing else', () => {
    const g = gadget();
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < M; c++) {
        const expected = c >= r * LOG_Q && c < (r + 1) * LOG_Q && c < NK ? 2 ** (c - r * LOG_Q) : 0;
        expect(g.data[r * M + c]).toBe(expected);
      }
    }
  });
  it('G * G^-1(X) = X mod q for random X, and G^-1(X) is 0/1', () => {
    for (let t = 0; t < 5; t++) {
      const x = uniform(N, M, rng);
      const bits = gInv(x);
      expect(bits.rows).toBe(M);
      expect([...bits.data].every((b) => b === 0 || b === 1)).toBe(true);
      expect(equal(mulSmall(gadget(), bits), x)).toBe(true);
    }
  });
  it('G^-1 of q - 1 is all ones in its k rows (the largest value)', () => {
    const x = zeros(N, 1);
    x.data[0] = Q - 1;
    const bits = gInv(x);
    for (let i = 0; i < LOG_Q; i++) expect(bits.data[i]).toBe(1);
  });
});

describe('MP12 trapdoor (toy size)', () => {
  const rng = seededRandom('trapdoor');
  const { a, trapdoor } = trapGen(rng);
  it('A T = G (unpadded), with T = [R; I] and R in {-1, 0, 1}', () => {
    expect([...trapdoor.r.data].every((v) => v === -1 || v === 0 || v === 1)).toBe(true);
    expect(equal(mulSmall(a, trapdoorMatrix(trapdoor)), gadgetUnpadded())).toBe(true);
  });
  it('SampleG returns z with G z = w mod q, and two calls differ', () => {
    const w = new Float64Array([5, Q - 1, 123456, 0]);
    const z1 = sampleG(w, rng);
    const z2 = sampleG(w, rng);
    const g = gadgetUnpadded();
    expect([...mulVec(g, z1)]).toEqual([...w]);
    expect([...mulVec(g, z2)]).toEqual([...w]);
    expect([...z1]).not.toEqual([...z2]);
  });
  it('SamplePre: A x = u, x short, and randomised (two preimages of one u differ)', () => {
    const u = new Float64Array([1, 2, 3, Q - 4]);
    const x1 = samplePre(a, trapdoor, u, rng);
    const x2 = samplePre(a, trapdoor, u, rng);
    expect([...mulVec(a, x1)]).toEqual([...u]);
    expect([...mulVec(a, x2)]).toEqual([...u]);
    expect([...x1]).not.toEqual([...x2]);
    expect(Math.max(...[...x1].map(Math.abs))).toBeLessThan(12 * trapdoor.s);
  });
  it('the preimage parameter s exceeds sigma_g * s1(T), as the perturbation needs', () => {
    expect(trapdoor.s1).toBeGreaterThan(1);
    expect(trapdoor.s).toBeGreaterThan(1.5 * trapdoor.s1);
  });
  it('matrix helpers agree: (A + A) x = 2 A x; transpose twice is the identity', () => {
    const b = uniform(N, M, rng);
    const twice = add(b, b);
    const ones = zeros(M, 1);
    ones.data.fill(1);
    expect(equal(mulSmall(twice, ones), add(mulSmall(b, ones), mulSmall(b, ones)))).toBe(true);
    expect(equal(transpose(transpose(b)), b)).toBe(true);
    expect(equal(mul(b, transpose(zeros(1, M))), zeros(N, 1))).toBe(true);
  });
});
