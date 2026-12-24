/**
 * MP12 gadget trapdoors (Micciancio–Peikert, EUROCRYPT 2012), toy size.
 *
 *   TrapGen:   A = [Abar | G - Abar R] with Abar uniform n x mbar and R with
 *              entries in {0, +1, -1} (probabilities 1/2, 1/4, 1/4).
 *              T = [R; I] satisfies A T = G (the unpadded gadget), so T is the
 *              trapdoor (MP12 §5.2, tag H = I).
 *   SampleG:   for q = 2^k, sample z with <g, z> = u mod q coordinate by
 *              coordinate, z_i from the discrete Gaussian on 2Z + (u_i mod 2)
 *              (MP12 §4.1).
 *   SamplePre: MP12 §5.4. Draw a perturbation p with covariance
 *              s^2 I - sigma_g^2 T T^T, set w = u - A p, z = SampleG(w), and
 *              output x = p + T z. Then A x = A p + G z = u.
 *
 * The perturbation is what stops x from leaking T. Its continuous part is
 * drawn with a floating-point Cholesky factor and then rounded with a
 * randomised discrete Gaussian, as MP12 describes. The widths used here are
 * smaller than MP12's proof asks for, and the perturbation is floating point,
 * so the output distribution is NOT the one the proofs need; the page says
 * so. The sampler is randomised throughout: plain rounding with the trapdoor,
 * as in GGH, gives outputs whose shape leaks it.
 */
import { LOG_Q, M, MBAR, N, NK, SIGMA_G, SIGMA_R, modq } from './params';
import { mulSmall, uniform, zeros, hcat, sub, mulVec, type Mat } from './matrix';
import { normal, sampleZ, type RandomSource } from './rand';

export interface Trapdoor {
  /** R, mbar x nk, entries in {-1, 0, 1}. */
  readonly r: Mat;
  /** Largest singular value of T = [R; I], measured. */
  readonly s1: number;
  /** Preimage standard deviation chosen from s1. */
  readonly s: number;
  /** Lower-triangular Cholesky factor of s^2 I - sigma_r^2 I - sigma_g^2 T T^T. */
  readonly chol: Float64Array;
}

export interface TrapGenResult {
  readonly a: Mat;
  readonly trapdoor: Trapdoor;
}

/** The n x nk gadget without padding. */
function gadgetNK(): Mat {
  const g = zeros(N, NK);
  for (let r = 0; r < N; r++) for (let i = 0; i < LOG_Q; i++) g.data[r * NK + r * LOG_Q + i] = 2 ** i;
  return g;
}

/** T T^T as a dense m x m Float64Array, for T = [R; I]. */
function ttT(r: Mat): Float64Array {
  const t = new Float64Array(M * NK);
  for (let i = 0; i < MBAR; i++) for (let j = 0; j < NK; j++) t[i * NK + j] = r.data[i * NK + j]!;
  for (let j = 0; j < NK; j++) t[(MBAR + j) * NK + j] = 1;
  const out = new Float64Array(M * M);
  for (let i = 0; i < M; i++) {
    for (let j = 0; j <= i; j++) {
      let acc = 0;
      for (let k = 0; k < NK; k++) acc += t[i * NK + k]! * t[j * NK + k]!;
      out[i * M + j] = acc;
      out[j * M + i] = acc;
    }
  }
  return out;
}

/** Largest singular value of T by power iteration on T^T T = R^T R + I. */
function largestSingular(r: Mat): number {
  const rtr = new Float64Array(NK * NK);
  for (let i = 0; i < NK; i++) {
    for (let j = 0; j < NK; j++) {
      let acc = 0;
      for (let k = 0; k < MBAR; k++) acc += r.data[k * NK + i]! * r.data[k * NK + j]!;
      rtr[i * NK + j] = acc + (i === j ? 1 : 0);
    }
  }
  let v = new Float64Array(NK).fill(1 / Math.sqrt(NK));
  let lambda = 0;
  for (let it = 0; it < 200; it++) {
    const w = new Float64Array(NK);
    for (let i = 0; i < NK; i++) {
      let acc = 0;
      for (let j = 0; j < NK; j++) acc += rtr[i * NK + j]! * v[j]!;
      w[i] = acc;
    }
    const norm = Math.hypot(...w);
    v = w.map((x) => x / norm);
    if (Math.abs(norm - lambda) < 1e-9 * norm) {
      lambda = norm;
      break;
    }
    lambda = norm;
  }
  return Math.sqrt(lambda);
}

function cholesky(a: Float64Array, n: number): Float64Array {
  const l = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = a[i * n + j]!;
      for (let k = 0; k < j; k++) sum -= l[i * n + k]! * l[j * n + k]!;
      if (i === j) {
        if (sum <= 0) throw new RangeError('perturbation covariance is not positive definite');
        l[i * n + i] = Math.sqrt(sum);
      } else {
        l[i * n + j] = sum / l[j * n + j]!;
      }
    }
  }
  return l;
}

export function trapGen(rng: RandomSource): TrapGenResult {
  const abar = uniform(N, MBAR, rng);
  const r = zeros(MBAR, NK);
  for (let k = 0; k < r.data.length; k++) {
    const b = rng.bytes(1)[0]! & 3; // 0,1 -> 0; 2 -> +1; 3 -> -1
    r.data[k] = b < 2 ? 0 : b === 2 ? 1 : -1;
  }
  const a = hcat(abar, sub(gadgetNK(), mulSmall(abar, r)));
  const s1 = largestSingular(r);
  // s^2 must exceed sigma_g^2 s1^2 + sigma_r^2 for the perturbation to exist;
  // a 10% margin keeps the Cholesky factor well conditioned.
  const s = 1.1 * Math.sqrt(SIGMA_G * SIGMA_G * s1 * s1 + SIGMA_R * SIGMA_R);
  const cov = ttT(r);
  const target = new Float64Array(M * M);
  for (let i = 0; i < M; i++) {
    for (let j = 0; j < M; j++) {
      target[i * M + j] = -SIGMA_G * SIGMA_G * cov[i * M + j]! + (i === j ? s * s - SIGMA_R * SIGMA_R : 0);
    }
  }
  return { a, trapdoor: { r, s1, s, chol: cholesky(target, M) } };
}

/** z in Z^nk with G z = w mod q (unpadded G), each z_i ~ D_{2Z + parity, sigma_g}. */
export function sampleG(w: Float64Array, rng: RandomSource): Float64Array {
  const z = new Float64Array(NK);
  for (let r = 0; r < N; r++) {
    let u = modq(w[r]!);
    for (let i = 0; i < LOG_Q; i++) {
      const parity = ((u % 2) + 2) % 2;
      // D_{2Z + parity, sigma} = 2 * D_{Z, -parity/2, sigma/2} + parity.
      const zi = 2 * sampleZ(rng, SIGMA_G / 2, -parity / 2) + parity;
      z[r * LOG_Q + i] = zi;
      u = (u - zi) / 2;
    }
  }
  return z;
}

/** A perturbation p in Z^m with covariance about s^2 I - sigma_g^2 T T^T. */
function perturbation(t: Trapdoor, rng: RandomSource): Float64Array {
  const g = new Float64Array(M);
  for (let i = 0; i < M; i++) g[i] = normal(rng);
  const p = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    let acc = 0;
    for (let k = 0; k <= i; k++) acc += t.chol[i * M + k]! * g[k]!;
    p[i] = sampleZ(rng, SIGMA_R, acc);
  }
  return p;
}

/** x in Z^m, short, with A x = u mod q. Randomised (MP12 §5.4). */
export function samplePre(a: Mat, t: Trapdoor, u: Float64Array, rng: RandomSource): Float64Array {
  const p = perturbation(t, rng);
  const ap = mulVec(a, p);
  const w = new Float64Array(N);
  for (let i = 0; i < N; i++) w[i] = modq(u[i]! - ap[i]!);
  const z = sampleG(w, rng);
  const x = new Float64Array(M);
  for (let i = 0; i < MBAR; i++) {
    let acc = 0;
    for (let j = 0; j < NK; j++) acc += t.r.data[i * NK + j]! * z[j]!;
    x[i] = p[i]! + acc;
  }
  for (let j = 0; j < NK; j++) x[MBAR + j] = p[MBAR + j]! + z[j]!;
  return x;
}

/** Exposed for tests: the unpadded gadget. */
export const gadgetUnpadded = gadgetNK;

/** Re-exported so callers can check A T = G without reaching into internals. */
export function trapdoorMatrix(t: Trapdoor): Mat {
  const out = zeros(M, NK);
  for (let i = 0; i < MBAR; i++) for (let j = 0; j < NK; j++) out.data[i * NK + j] = t.r.data[i * NK + j]!;
  for (let j = 0; j < NK; j++) out.data[(MBAR + j) * NK + j] = 1;
  return out;
}

