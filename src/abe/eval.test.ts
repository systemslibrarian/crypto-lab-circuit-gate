import { describe, expect, it } from 'vitest';
import { gadget } from '../lwe/gadget';
import { add, equal, scale, tmulVec, uniform } from '../lwe/matrix';
import { ELL, M, N, centred } from '../lwe/params';
import { sampleZ, seededRandom } from '../lwe/rand';
import { compile, evalArith, parseGates } from './circuit';
import { evalCt, evalPk } from './eval';

/*
 * Invariant 3, written from the defining relation: for every wire w,
 * c_w - (v_w G + B_w)^T s is small. Here the inputs are built directly as
 * c_i = (x_i G + B_i)^T s + e_i with small e_i, so the check uses nothing
 * from bgg.ts.
 */
function inputs(seed: string, x: number[]) {
  const rng = seededRandom(seed);
  const bs = Array.from({ length: ELL }, () => uniform(N, M, rng));
  const s = new Float64Array(N).map(() => rng.uniformQ());
  const cs = bs.map((b, i) => {
    const e = new Float64Array(M).map(() => sampleZ(rng, 3));
    return tmulVec(add(scale(gadget(), x[i]!), b), s).map((v, j) => ((v + e[j]!) % 2 ** 26 + 2 ** 26) % 2 ** 26);
  });
  return { bs, s, cs };
}

function residual(cw: Float64Array, value: number, bw: ReturnType<typeof uniform>, s: Float64Array): number {
  const expected = tmulVec(add(scale(gadget(), value), bw), s);
  let best = 0;
  for (let j = 0; j < M; j++) best = Math.max(best, Math.abs(centred(cw[j]! - expected[j]!)));
  return best;
}

const CIRCUITS = [
  'NOT x1',
  'AND x1 x2',
  'OR x1 x2',
  'XOR x3 x4',
  'AND x1 x2; AND x3 x4; OR g1 g2',
  'XOR x1 x2; XOR x3 x4; XOR g1 g2',
  'XOR x1 x2; XOR x3 g1; XOR x4 g2',
];

describe('invariant 3: key-homomorphism, Eval_pk against Eval_ct', () => {
  for (const src of CIRCUITS) {
    it(`${src}: every wire satisfies c_w ~ (v_w G + B_w)^T s, and both sides agree on every B_w`, () => {
      for (const x of [
        [1, 1, 1, 1],
        [1, 0, 1, 0],
        [0, 0, 0, 1],
      ]) {
        const { bs, s, cs } = inputs(`homo-${src}-${x.join('')}`, x);
        const c = compile(ELL, parseGates(ELL, src));
        const pk = evalPk(c, bs);
        const ct = evalCt(c, x, bs, cs);
        const vals = evalArith(c, x);
        expect(pk.length).toBe(ct.cs.length);
        for (let w = 0; w < pk.length; w++) {
          expect(equal(pk[w]!, ct.bs[w]!), `B on wire ${w}`).toBe(true);
          // Small means far below q/2: the residual of a garbage wire is uniform.
          expect(residual(ct.cs[w]!, vals[w]!, pk[w]!, s), `wire ${w}`).toBeLessThan(2 ** 20);
        }
      }
    });
  }

  it('a multiplication uses the second input value v_b: dropping it breaks the relation', () => {
    const x = [1, 1, 0, 0];
    const { bs, s, cs } = inputs('mul-vb', x);
    const c = compile(ELL, parseGates(ELL, 'AND x1 x2'));
    const pk = evalPk(c, bs);
    const ct = evalCt(c, x, bs, cs);
    const w = c.gates.findIndex((g) => g.kind === 'mul') + ELL;
    expect(residual(ct.cs[w]!, 1, pk[w]!, s)).toBeLessThan(2 ** 20);
    // Same ciphertext, claimed value 0: the relation fails by a full G^T s.
    expect(residual(ct.cs[w]!, 0, pk[w]!, s)).toBeGreaterThan(2 ** 20);
  });

  it('the constant shift is public-key only: (vG + B)^T s = ((v + 1)G + (B - G))^T s', () => {
    const x = [0, 0, 0, 0];
    const { bs, cs } = inputs('shift', x);
    const c = compile(ELL, parseGates(ELL, 'NOT x1'));
    const pk = evalPk(c, bs);
    const ct = evalCt(c, x, bs, cs);
    const shiftWire = c.gates.findIndex((g) => g.kind === 'shift') + ELL;
    const before = shiftWire - 1;
    expect(Array.from(ct.cs[shiftWire]!)).toEqual(Array.from(ct.cs[before]!));
    expect(equal(pk[shiftWire]!, add(pk[before]!, scale(gadget(), -1)))).toBe(true);
  });
});
