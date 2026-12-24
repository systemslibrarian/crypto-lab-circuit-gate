/**
 * Toy parameters, chosen for speed and a visible depth budget. NOT SECURE:
 * n = 4 is far below any security level, and the lab claims none.
 *
 * Exactness. Every entry is an integer in [0, q) held in a JS Number, with
 * q = 2^26. A product of two entries is below 2^52, and every multiply-add
 * below reduces before the next one, so every intermediate stays below 2^53,
 * where Numbers are exact (tested in params.test.ts).
 *
 * Dimensions follow BGG+14: A, B_i, D and G are n x m. MP12's trapdoor form
 * A = [Abar | G - Abar R] needs m = mbar + n k; G (n x nk) is padded with zero
 * columns to n x m.
 *
 * Gaussians are written by their standard deviation throughout this lab, not
 * by the papers' width parameter s = sigma * sqrt(2 pi).
 */
export const N = 4;
export const LOG_Q = 26;
export const Q = 2 ** LOG_Q;
export const HALF_Q = Q / 2; // ceil(q/2), q even
export const QUARTER_Q = Q / 4; // the decryption margin
export const NK = N * LOG_Q; // gadget width, 104
/**
 * Width of the uniform part of A. MP12's statistical version takes mbar around n log q so that
 * Abar R is statistically close to uniform, which matters for security and
 * not for correctness. This lab claims no security, and a small mbar keeps
 * the trapdoor T = [R; I] short (largest singular value about 8 instead of
 * about 14 at mbar = nk), which buys the noise headroom for a depth-2 budget.
 */
export const MBAR = 8;
export const M = MBAR + NK; // 112
export const ELL = 4; // attributes in the public key

/** Standard deviation of the LWE errors e0, e1 (tiny, for headroom; toy only). */
export const SIGMA_E = 0.5;
/** Standard deviation of the gadget sampler SampleG (MP12 §4.1, q = 2^k). Below
 * the smoothing parameter at this size: correct preimages, unverified distribution. */
export const SIGMA_G = 1.5;
/** Standard deviation of the randomised rounding of the perturbation (MP12 §5.4). */
export const SIGMA_R = 1.5;
/** Tail cut for every discrete Gaussian: |x - c| <= TAIL * sigma. */
export const TAIL = 12;

/**
 * The depth budget at these parameters, measured rather than derived: on the
 * worst-case ladder (each XOR takes the deeper wire on its noise-multiplied
 * input), depth 2 decrypts with the decryption noise at about a third of q/4,
 * and depth 3 passes q/4. The noise also depends on which input of a product
 * is deep, so other depth-3 circuits can still decrypt (see Exhibit 6).
 * Pinned by src/abe/bgg.test.ts.
 */
export const D_MAX = 2;

export function modq(x: number): number {
  const r = x % Q;
  return r < 0 ? r + Q : r;
}

/** Centred representative in (-q/2, q/2]. */
export function centred(x: number): number {
  const r = modq(x);
  return r > HALF_Q ? r - Q : r;
}
