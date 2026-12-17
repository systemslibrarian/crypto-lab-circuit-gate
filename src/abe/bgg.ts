/**
 * BGG+14 §4.4: key-policy ABE for circuits from LWE, at toy parameters.
 *
 *   Setup   (A, T_A) <- TrapGen; D, B_1..B_ell uniform n x m.
 *   Keygen  B_f = Eval_pk(f, B); R_f in Z^{2m x m} short with (A | B_f) R_f = D.
 *           BGG's Lemma 2.8 part 1 names this sampler SampleRight: the
 *           trapdoor of the LEFT block A is extended to (A | B_f)
 *           (ExtendRight, then SampleD). Agrawal–Boneh–Boyen 2010 call the
 *           same operation SampleLeft; see docs/accuracy-findings.md.
 *           Built here the ABB way: the bottom block R_bot is drawn from a
 *           discrete Gaussian, and each column of the top block solves
 *           A r = d_j - B_f r_bot,j with MP12 SamplePre.
 *   Enc     s uniform; e0, e1 Gaussian; S_i uniform in {+1,-1}^{m x m};
 *           c_in = A^T s + e0, c_i = (x_i G + B_i)^T s + S_i^T e0,
 *           c_out = D^T s + e1 + ceil(q/2) mu.
 *           The S_i are there for the proof (the simulator's Eval_sim needs
 *           the noise to have that shape); correctness alone would not.
 *   Dec     if f(x) != 0 output ⊥ before any arithmetic. Otherwise
 *           c_f = Eval_ct(f, x, B, c); v = c_out - R_f^T (c_in | c_f);
 *           bit j = 1 iff the centred v_j is at least q/4 in absolute value.
 */
import { gadget } from '../lwe/gadget';
import { ELL, HALF_Q, M, N, QUARTER_Q, SIGMA_E, centred, modq } from '../lwe/params';
import { add, mulSmall, scale, tmulVec, tmulVecSmall, uniform, vecAdd, vecSub, zeros, type Mat } from '../lwe/matrix';
import { sampleZ, type RandomSource } from '../lwe/rand';
import { samplePre, trapGen, type Trapdoor } from '../lwe/trapdoor';
import { compile, evalArith, type ArithCircuit, type BoolGate } from './circuit';
import { evalCt, evalPk } from './eval';

export interface PublicKey {
  readonly a: Mat;
  readonly d: Mat;
  readonly bs: readonly Mat[];
}

export interface MasterKey {
  readonly pk: PublicKey;
  readonly trapdoor: Trapdoor;
}

export interface Key {
  readonly circuit: ArithCircuit;
  readonly gates: readonly BoolGate[];
  readonly bF: Mat;
  /** R_f = [top; bottom], each m x m, small signed integers. */
  readonly top: Mat;
  readonly bottom: Mat;
  readonly sigma: number;
}

export interface Ciphertext {
  readonly x: readonly number[];
  readonly cIn: Float64Array;
  readonly cs: readonly Float64Array[];
  readonly cOut: Float64Array;
}

export interface EncWitness {
  readonly s: Float64Array;
  readonly e0: Float64Array;
  readonly e1: Float64Array;
}

export class AttributeError extends RangeError {}

export function setup(rng: RandomSource): MasterKey {
  const { a, trapdoor } = trapGen(rng);
  const d = uniform(N, M, rng);
  const bs = Array.from({ length: ELL }, () => uniform(N, M, rng));
  return { pk: { a, d, bs }, trapdoor };
}

export function keygen(msk: MasterKey, gates: readonly BoolGate[], rng: RandomSource): Key {
  const circuit = compile(ELL, gates);
  const wires = evalPk(circuit, msk.pk.bs);
  const bF = wires[circuit.output]!;
  const sigma = msk.trapdoor.s;
  const bottom = zeros(M, M);
  for (let k = 0; k < bottom.data.length; k++) bottom.data[k] = sampleZ(rng, sigma);
  // Target for the top block: D - B_f R_bot, one column at a time.
  const rest = mulSmall(bF, bottom);
  const top = zeros(M, M);
  for (let j = 0; j < M; j++) {
    const u = new Float64Array(N);
    for (let i = 0; i < N; i++) u[i] = modq(msk.pk.d.data[i * M + j]! - rest.data[i * M + j]!);
    const col = samplePre(msk.pk.a, msk.trapdoor, u, rng);
    for (let i = 0; i < M; i++) top.data[i * M + j] = col[i]!;
  }
  return { circuit, gates, bF, top, bottom, sigma };
}

/** (A | B_f) R_f mod q, for the on-screen check against D. */
export function keyImage(pk: PublicKey, key: Key): Mat {
  return add(mulSmall(pk.a, key.top), mulSmall(key.bF, key.bottom));
}

export function encrypt(
  pk: PublicKey,
  x: readonly number[],
  mu: readonly number[],
  rng: RandomSource,
): { ct: Ciphertext; witness: EncWitness } {
  if (x.length !== pk.bs.length) throw new AttributeError(`${x.length} attribute values for a public key with ${pk.bs.length}`);
  x.forEach((v, i) => {
    if (v !== 0 && v !== 1) throw new AttributeError(`x${i + 1} = ${v}: Boolean mode takes 0 or 1 (the multiplication noise bound assumes p = 1)`);
  });
  if (mu.length !== M || mu.some((b) => b !== 0 && b !== 1)) throw new AttributeError(`the message is ${M} bits`);
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) s[i] = rng.uniformQ();
  const e0 = new Float64Array(M).map(() => sampleZ(rng, SIGMA_E));
  const e1 = new Float64Array(M).map(() => sampleZ(rng, SIGMA_E));
  const g = gadget();
  const cIn = vecAdd(tmulVec(pk.a, s), e0.map(modq));
  const cs = pk.bs.map((b, i) => {
    const si = zeros(M, M);
    const bits = rng.bytes(Math.ceil((M * M) / 8));
    for (let k = 0; k < si.data.length; k++) si.data[k] = (bits[k >> 3]! >> (k & 7)) & 1 ? 1 : -1;
    const h = x[i] === 1 ? add(g, b) : b;
    return vecAdd(tmulVec(h, s), tmulVecSmall(si, e0));
  });
  const cOut = tmulVec(pk.d, s).map((v, j) => modq(v + e1[j]! + HALF_Q * mu[j]!));
  return { ct: { x: [...x], cIn, cs, cOut }, witness: { s, e0, e1 } };
}

export interface Decryption {
  readonly refused: boolean;
  /** Recovered bits, or null when refused. */
  readonly bits: number[] | null;
  /** The pre-rounding vector v, centred, or null when refused. */
  readonly v: number[] | null;
  readonly cF: Float64Array | null;
}

export function fValue(key: Key, x: readonly number[]): number {
  return evalArith(key.circuit, x)[key.circuit.output]!;
}

/**
 * Decrypt. With `force`, run the arithmetic even when f(x) != 0, for the
 * page's demonstration that the output is then garbage; the real Dec never
 * does (BGG §4.4 outputs ⊥ first).
 */
export function decrypt(pk: PublicKey, key: Key, ct: Ciphertext, opts: { force?: boolean; cF?: Float64Array } = {}): Decryption {
  if (fValue(key, ct.x) !== 0 && !opts.force) return { refused: true, bits: null, v: null, cF: null };
  const cF = opts.cF ?? evalCt(key.circuit, ct.x, pk.bs, ct.cs).cs[key.circuit.output]!;
  const v = vecSub(vecSub(ct.cOut, tmulVecSmall(key.top, ct.cIn)), tmulVecSmall(key.bottom, cF));
  const cv = Array.from(v, centred);
  return { refused: false, bits: cv.map((x) => (Math.abs(x) >= QUARTER_Q ? 1 : 0)), v: cv, cF };
}

/** Measured decryption noise: v - ceil(q/2) mu, centred, largest |entry|. */
export function decryptionNoise(v: readonly number[], mu: readonly number[]): number {
  let best = 0;
  v.forEach((x, j) => (best = Math.max(best, Math.abs(centred(x - HALF_Q * mu[j]!)))));
  return best;
}

/** Key-homomorphism residual for a wire: c_w - (v_w G + B_w)^T s, centred inf-norm. */
export function wireNoise(cw: Float64Array, value: number, bw: Mat, s: Float64Array): number {
  const h = add(scale(gadget(), value), bw);
  const expected = tmulVec(h, s);
  let best = 0;
  for (let j = 0; j < M; j++) best = Math.max(best, Math.abs(centred(cw[j]! - expected[j]!)));
  return best;
}

export function randomMessage(rng: RandomSource): number[] {
  const bytes = rng.bytes(M / 8);
  return Array.from({ length: M }, (_, j) => (bytes[j >> 3]! >> (j & 7)) & 1);
}


