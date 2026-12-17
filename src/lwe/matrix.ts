/**
 * Dense integer matrices over Z_q, row-major in a Float64Array.
 *
 * `mul` reduces after every multiply-add, so with entries in [0, q) and
 * q = 2^26 every intermediate is below 2^53 (see params.ts). `mulSmall` is for
 * a right-hand factor whose entries are small signed integers (G^-1 output,
 * trapdoor matrices, keys); it accumulates signed and reduces once per entry,
 * and asserts the accumulator stays exact.
 */
import { Q, modq, centred } from './params';
import type { RandomSource } from './rand';

export interface Mat {
  readonly rows: number;
  readonly cols: number;
  readonly data: Float64Array;
}

export function zeros(rows: number, cols: number): Mat {
  return { rows, cols, data: new Float64Array(rows * cols) };
}

export function at(a: Mat, i: number, j: number): number {
  return a.data[i * a.cols + j]!;
}

export function uniform(rows: number, cols: number, rng: RandomSource): Mat {
  const m = zeros(rows, cols);
  for (let k = 0; k < m.data.length; k++) m.data[k] = rng.uniformQ();
  return m;
}

export function fromRows(rows: number[][]): Mat {
  const m = zeros(rows.length, rows[0]!.length);
  rows.forEach((r, i) => r.forEach((v, j) => (m.data[i * m.cols + j] = v)));
  return m;
}

function check(cond: boolean, msg: string): void {
  if (!cond) throw new RangeError(msg);
}

/** a * b mod q, both factors with entries in [0, q). */
export function mul(a: Mat, b: Mat): Mat {
  check(a.cols === b.rows, `shape ${a.rows}x${a.cols} times ${b.rows}x${b.cols}`);
  const out = zeros(a.rows, b.cols);
  for (let i = 0; i < a.rows; i++) {
    for (let k = 0; k < a.cols; k++) {
      const aik = a.data[i * a.cols + k]!;
      if (aik === 0) continue;
      const rowB = k * b.cols;
      const rowO = i * b.cols;
      for (let j = 0; j < b.cols; j++) {
        out.data[rowO + j] = (out.data[rowO + j]! + aik * b.data[rowB + j]!) % Q;
      }
    }
  }
  return out;
}

/** a * s mod q where s has small signed entries; one reduction per entry. */
export function mulSmall(a: Mat, s: Mat): Mat {
  check(a.cols === s.rows, `shape ${a.rows}x${a.cols} times ${s.rows}x${s.cols}`);
  const out = zeros(a.rows, s.cols);
  for (let i = 0; i < a.rows; i++) {
    const rowO = i * s.cols;
    for (let k = 0; k < a.cols; k++) {
      const aik = a.data[i * a.cols + k]!;
      if (aik === 0) continue;
      const rowS = k * s.cols;
      for (let j = 0; j < s.cols; j++) {
        const v = s.data[rowS + j]!;
        if (v !== 0) out.data[rowO + j] = out.data[rowO + j]! + aik * v;
      }
    }
    for (let j = 0; j < s.cols; j++) {
      const v = out.data[rowO + j]!;
      check(Math.abs(v) < 2 ** 53, 'mulSmall accumulator left the exact range');
      out.data[rowO + j] = modq(v);
    }
  }
  return out;
}

export function add(a: Mat, b: Mat): Mat {
  check(a.rows === b.rows && a.cols === b.cols, 'add: shapes differ');
  const out = zeros(a.rows, a.cols);
  for (let k = 0; k < a.data.length; k++) out.data[k] = (a.data[k]! + b.data[k]!) % Q;
  return out;
}

export function sub(a: Mat, b: Mat): Mat {
  check(a.rows === b.rows && a.cols === b.cols, 'sub: shapes differ');
  const out = zeros(a.rows, a.cols);
  for (let k = 0; k < a.data.length; k++) out.data[k] = modq(a.data[k]! - b.data[k]!);
  return out;
}

/** c * a mod q for a small integer c (gate weights, constant shifts). */
export function scale(a: Mat, c: number): Mat {
  const out = zeros(a.rows, a.cols);
  for (let k = 0; k < a.data.length; k++) out.data[k] = modq(a.data[k]! * c);
  return out;
}

export function neg(a: Mat): Mat {
  return scale(a, -1);
}

export function equal(a: Mat, b: Mat): boolean {
  if (a.rows !== b.rows || a.cols !== b.cols) return false;
  for (let k = 0; k < a.data.length; k++) if (modq(a.data[k]!) !== modq(b.data[k]!)) return false;
  return true;
}

/** Concatenate horizontally. */
export function hcat(...ms: Mat[]): Mat {
  const rows = ms[0]!.rows;
  const cols = ms.reduce((s, m) => s + m.cols, 0);
  const out = zeros(rows, cols);
  let off = 0;
  for (const m of ms) {
    check(m.rows === rows, 'hcat: row counts differ');
    for (let i = 0; i < rows; i++) for (let j = 0; j < m.cols; j++) out.data[i * cols + off + j] = m.data[i * m.cols + j]!;
    off += m.cols;
  }
  return out;
}

/** Stack vertically. */
export function vcat(...ms: Mat[]): Mat {
  const cols = ms[0]!.cols;
  const rows = ms.reduce((s, m) => s + m.rows, 0);
  const out = zeros(rows, cols);
  let off = 0;
  for (const m of ms) {
    check(m.cols === cols, 'vcat: column counts differ');
    out.data.set(m.data, off * cols);
    off += m.rows;
  }
  return out;
}

/** Rows [r0, r1). */
export function rowSlice(a: Mat, r0: number, r1: number): Mat {
  return { rows: r1 - r0, cols: a.cols, data: a.data.slice(r0 * a.cols, r1 * a.cols) };
}

/** Columns [c0, c1). */
export function colSlice(a: Mat, c0: number, c1: number): Mat {
  const out = zeros(a.rows, c1 - c0);
  for (let i = 0; i < a.rows; i++) for (let j = c0; j < c1; j++) out.data[i * out.cols + j - c0] = a.data[i * a.cols + j]!;
  return out;
}

export function transpose(a: Mat): Mat {
  const out = zeros(a.cols, a.rows);
  for (let i = 0; i < a.rows; i++) for (let j = 0; j < a.cols; j++) out.data[j * a.rows + i] = a.data[i * a.cols + j]!;
  return out;
}

/* ---------- vectors ---------- */

/** a^T v mod q: a is r x c, v has length r, the result has length c. */
export function tmulVec(a: Mat, v: Float64Array): Float64Array {
  check(v.length === a.rows, `tmulVec: ${a.rows} rows, vector of ${v.length}`);
  const out = new Float64Array(a.cols);
  for (let i = 0; i < a.rows; i++) {
    const vi = v[i]!;
    if (vi === 0) continue;
    const row = i * a.cols;
    for (let j = 0; j < a.cols; j++) out[j] = (out[j]! + vi * a.data[row + j]!) % Q;
  }
  return out;
}

/** a v mod q. */
export function mulVec(a: Mat, v: Float64Array): Float64Array {
  check(v.length === a.cols, `mulVec: ${a.cols} cols, vector of ${v.length}`);
  const out = new Float64Array(a.rows);
  for (let i = 0; i < a.rows; i++) {
    let acc = 0;
    const row = i * a.cols;
    for (let j = 0; j < a.cols; j++) acc = (acc + a.data[row + j]! * modq(v[j]!)) % Q;
    out[i] = acc;
  }
  return out;
}

/** S^T v mod q for S with small signed entries and v in [0, q). */
export function tmulVecSmall(s: Mat, v: Float64Array): Float64Array {
  check(v.length === s.rows, `tmulVecSmall: ${s.rows} rows, vector of ${v.length}`);
  const out = new Float64Array(s.cols);
  for (let i = 0; i < s.rows; i++) {
    const vi = modq(v[i]!);
    if (vi === 0) continue;
    const row = i * s.cols;
    for (let j = 0; j < s.cols; j++) {
      const sij = s.data[row + j]!;
      if (sij !== 0) out[j] = out[j]! + sij * vi;
    }
  }
  for (let j = 0; j < s.cols; j++) {
    check(Math.abs(out[j]!) < 2 ** 53, 'tmulVecSmall accumulator left the exact range');
    out[j] = modq(out[j]!);
  }
  return out;
}

export function vecAdd(a: Float64Array, b: Float64Array): Float64Array {
  return a.map((x, i) => (x + b[i]!) % Q);
}

export function vecSub(a: Float64Array, b: Float64Array): Float64Array {
  return a.map((x, i) => modq(x - b[i]!));
}

export function vecScale(a: Float64Array, c: number): Float64Array {
  return a.map((x) => modq(x * c));
}

/** Largest |entry| after centring into (-q/2, q/2]. */
export function infNorm(v: Float64Array | readonly number[]): number {
  let best = 0;
  for (const x of v) best = Math.max(best, Math.abs(centred(x)));
  return best;
}

export function matInfNorm(a: Mat): number {
  let best = 0;
  for (const x of a.data) best = Math.max(best, Math.abs(x));
  return best;
}
