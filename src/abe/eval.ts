/**
 * Key-homomorphic evaluation (BGG+14 §4.2–4.3).
 *
 * Eval_pk works on public matrices only. Eval_ct works on the ciphertext and
 * the public attribute values. They are written as two separate functions
 * with no shared helper for the gate step, so that a mistake in one is caught
 * by comparing it with the other (invariant 3).
 *
 * Gate rules, for inputs with values v_a, v_b, matrices B_a, B_b and
 * ciphertext pieces c_a ~ (v_a G + B_a)^T s, c_b ~ (v_b G + B_b)^T s:
 *
 *   add   B = sum coef_i B_i          c = sum coef_i c_i
 *   mul   R = G^-1(-B_a)              B = B_b R        c = R^T c_b + v_b c_a
 *         (BGG eq. (8)–(10) with k = 2 and alpha = 1; check:
 *          R^T c_b + v_b c_a = (v_b G R + B_b R + v_a v_b G + v_b B_a)^T s
 *                            = (v_a v_b G + B_b R)^T s, since G R = -B_a.)
 *   shift B = B_a - c G               c = c_a
 *   zero  B = 0                       c = 0
 *
 * Weighted sums. BGG multiply each input by R_i = G^-1(alpha_i G) so that any
 * alpha_i in Z_q works, at a noise factor of about m. This lab's weights are
 * only -2, -1 and 1, so it scales directly: the identity
 * sum alpha_i (v_i G + B_i) = (sum alpha_i v_i) G + sum alpha_i B_i is exact,
 * and the noise grows by sum |alpha_i| instead.
 */
import { gadget, gInv } from '../lwe/gadget';
import { M, N, Q, modq } from '../lwe/params';
import { add, mulSmall, scale, sub, transpose, zeros, type Mat } from '../lwe/matrix';
import type { ArithCircuit } from './circuit';

/** Public side: one matrix per wire; the last relevant one is B_f. */
export function evalPk(c: ArithCircuit, bs: readonly Mat[]): Mat[] {
  if (bs.length < c.ell) throw new RangeError(`the circuit reads ${c.ell} attributes; the public key holds ${bs.length}`);
  const w: Mat[] = bs.slice(0, c.ell);
  const g = gadget();
  for (const gate of c.gates) {
    switch (gate.kind) {
      case 'add': {
        let acc = zeros(N, M);
        for (const t of gate.terms) acc = add(acc, scale(w[t.wire]!, t.coef));
        w.push(acc);
        break;
      }
      case 'mul': {
        const r = gInv(scale(w[gate.a]!, -1));
        w.push(mulSmall(w[gate.b]!, r));
        break;
      }
      case 'shift':
        w.push(sub(w[gate.a]!, scale(g, gate.c)));
        break;
      case 'zero':
        w.push(zeros(N, M));
        break;
    }
  }
  return w;
}

export interface CtEval {
  /** One ciphertext vector per wire. */
  readonly cs: Float64Array[];
  /** The public matrices Eval_ct needed along the way, recomputed here. */
  readonly bs: Mat[];
}

/**
 * Ciphertext side. Needs the attribute values x (public in ABE: BGG §1.1 note
 * that the multiplication step uses v_b, which is why this gives ABE and not
 * attribute hiding).
 */
export function evalCt(
  c: ArithCircuit,
  x: readonly number[],
  bs: readonly Mat[],
  cts: readonly Float64Array[],
): CtEval {
  if (x.length !== c.ell || cts.length < c.ell) throw new RangeError('one value and one ciphertext piece per attribute');
  const vals: number[] = [...x];
  const mats: Mat[] = bs.slice(0, c.ell);
  const vecs: Float64Array[] = cts.slice(0, c.ell).map((v) => Float64Array.from(v));
  const gTr = transpose(gadget());
  for (const gate of c.gates) {
    if (gate.kind === 'add') {
      let b = zeros(N, M);
      const v = new Float64Array(M);
      let val = 0;
      for (const t of gate.terms) {
        const bi = mats[t.wire]!;
        const ci = vecs[t.wire]!;
        for (let k = 0; k < b.data.length; k++) b.data[k] = modq(b.data[k]! + t.coef * bi.data[k]!);
        for (let j = 0; j < M; j++) v[j] = modq(v[j]! + t.coef * ci[j]!);
        val += t.coef * vals[t.wire]!;
      }
      mats.push(b);
      vecs.push(v);
      vals.push(val);
    } else if (gate.kind === 'mul') {
      const ba = mats[gate.a]!;
      // R = G^-1(-B_a), computed entrywise here rather than through gInv's
      // matrix helper, then applied as R^T c_b.
      const negBa = zeros(N, M);
      for (let k = 0; k < ba.data.length; k++) negBa.data[k] = modq(-ba.data[k]!);
      const r = gInv(negBa);
      const cb = vecs[gate.b]!;
      const ca = vecs[gate.a]!;
      const vb = vals[gate.b]!;
      const out = new Float64Array(M);
      for (let j = 0; j < M; j++) {
        let acc = 0;
        for (let i = 0; i < M; i++) if (r.data[i * M + j] === 1) acc += cb[i]!;
        out[j] = modq(acc + vb * ca[j]!);
      }
      // The matrix this ciphertext is now under: B_b R.
      const bb = mats[gate.b]!;
      const bm = zeros(N, M);
      for (let row = 0; row < N; row++) {
        for (let j = 0; j < M; j++) {
          let acc = 0;
          for (let i = 0; i < M; i++) if (r.data[i * M + j] === 1) acc += bb.data[row * M + i]!;
          bm.data[row * M + j] = acc % Q;
        }
      }
      mats.push(bm);
      vecs.push(out);
      vals.push(vals[gate.a]! * vb);
    } else if (gate.kind === 'shift') {
      const ba = mats[gate.a]!;
      const bm = zeros(N, M);
      // B - cG: G^T is m x n; G[row][col] = gTr[col][row].
      for (let row = 0; row < N; row++) {
        for (let j = 0; j < M; j++) bm.data[row * M + j] = modq(ba.data[row * M + j]! - gate.c * gTr.data[j * N + row]!);
      }
      mats.push(bm);
      vecs.push(Float64Array.from(vecs[gate.a]!));
      vals.push(vals[gate.a]! + gate.c);
    } else {
      mats.push(zeros(N, M));
      vecs.push(new Float64Array(M));
      vals.push(0);
    }
  }
  return { cs: vecs, bs: mats };
}
