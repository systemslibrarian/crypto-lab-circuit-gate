/**
 * The gadget matrix and its decomposition (MP12 §4; BGG+14 Lemma 2.4 part 4).
 *
 * g = (1, 2, 4, ..., 2^(k-1)) with k = log2 q, and G = I_n (x) g^T is n x nk,
 * padded here with zero columns to n x m. Column r*k + i of G holds 2^i in
 * row r. G^-1(M) writes each entry of M in binary, bit i of row r going to row
 * r*k + i, and leaves the padding rows zero, so that G * G^-1(M) = M mod q and
 * every entry of G^-1(M) is 0 or 1. BGG calls this bit decomposition BD.
 */
import { LOG_Q, M, N, NK } from './params';
import { zeros, type Mat } from './matrix';

let cached: Mat | null = null;

/** G, n x m (gadget in the first nk columns, zero padding after). */
export function gadget(): Mat {
  if (cached) return cached;
  const g = zeros(N, M);
  for (let r = 0; r < N; r++) for (let i = 0; i < LOG_Q; i++) g.data[r * M + r * LOG_Q + i] = 2 ** i;
  cached = g;
  return g;
}

/** G^-1(X) for an n x c matrix X over Z_q: an m x c matrix of bits. */
export function gInv(x: Mat): Mat {
  if (x.rows !== N) throw new RangeError(`G^-1 needs ${N} rows, got ${x.rows}`);
  const out = zeros(M, x.cols);
  for (let r = 0; r < N; r++) {
    for (let j = 0; j < x.cols; j++) {
      let v = x.data[r * x.cols + j]!;
      for (let i = 0; i < LOG_Q; i++) {
        out.data[(r * LOG_Q + i) * x.cols + j] = v % 2;
        v = Math.floor(v / 2);
      }
    }
  }
  return out;
}

export const GADGET_WIDTH = NK;
