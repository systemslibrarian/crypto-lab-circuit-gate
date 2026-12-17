/**
 * Boolean policy circuits and their arithmetic form.
 *
 * Wires 0..ell-1 are the attributes x1..x_ell. Gate k writes wire ell + k and
 * may read only earlier wires, which rules out cycles by construction. The
 * policy P is the last gate's wire; an empty circuit is the constant policy
 * P = 1 ("everyone").
 *
 * BGG+14 decrypts when f(x) = 0, GVW13 when P(x) = 1. The lab compiles
 * f = 1 - P, so the two conventions agree: f(x) = 0 exactly when P(x) = 1.
 *
 * Arithmetic gates (BGG+14 §4.2 has weighted sums and products; constants are
 * this lab's addition, see `shift`):
 *   add   value = sum coef_i * v_i            (small integer weights)
 *   mul   value = v_a * v_b                   (both inputs in {0, 1})
 *   shift value = v_a + c                     (public-key side only:
 *         (vG + B)^T s = ((v + c) G + (B - cG))^T s, so the ciphertext is
 *         unchanged and the public matrix becomes B - cG)
 *   zero  value = 0, B = 0, c = 0             (the constant policy's f)
 * Boolean gates compile as
 *   NOT a   = 1 - a              add([a,-1]) then shift(+1)
 *   AND a b = a b                mul
 *   OR  a b = a + b - a b        mul, then add
 *   XOR a b = a + b - 2 a b      mul, then add
 */
export type BoolOp = 'AND' | 'OR' | 'XOR' | 'NOT';

export interface BoolGate {
  readonly op: BoolOp;
  readonly a: number;
  readonly b?: number;
}

export type ArithGate =
  | { readonly kind: 'add'; readonly terms: readonly { readonly wire: number; readonly coef: number }[] }
  | { readonly kind: 'mul'; readonly a: number; readonly b: number }
  | { readonly kind: 'shift'; readonly a: number; readonly c: number }
  | { readonly kind: 'zero' };

export interface ArithCircuit {
  readonly ell: number;
  /** Gate i writes wire ell + i. */
  readonly gates: readonly ArithGate[];
  /** Wire holding P. */
  readonly policyWire: number | 'one';
  /** Wire holding f = 1 - P. */
  readonly output: number;
  /** For each Boolean gate, the arithmetic wire holding its value. */
  readonly boolWires: readonly number[];
}

export class CircuitError extends Error {}

export function validate(ell: number, gates: readonly BoolGate[]): void {
  const used = new Set<number>();
  gates.forEach((g, k) => {
    const self = ell + k;
    const inputs = g.op === 'NOT' ? [g.a] : [g.a, g.b];
    if (g.op === 'NOT' && g.b !== undefined) throw new CircuitError(`gate ${k + 1}: NOT takes one input`);
    for (const w of inputs) {
      if (w === undefined || !Number.isInteger(w)) throw new CircuitError(`gate ${k + 1}: ${g.op} needs two inputs`);
      if (w < 0) throw new CircuitError(`gate ${k + 1}: no wire ${w}`);
      if (w >= self) {
        throw new CircuitError(
          w === self
            ? `gate ${k + 1} reads its own output: a cycle`
            : `gate ${k + 1} reads wire ${wireName(ell, w)}, which is not computed yet: a cycle or a forward wire`,
        );
      }
      used.add(w);
    }
  });
  for (let k = 0; k + 1 < gates.length; k++) {
    if (!used.has(ell + k)) throw new CircuitError(`gate ${k + 1}'s output is never used: a dangling wire`);
  }
}

export function wireName(ell: number, w: number): string {
  return w < ell ? `x${w + 1}` : `g${w - ell + 1}`;
}

export function evalBool(ell: number, gates: readonly BoolGate[], x: readonly number[]): number {
  if (gates.length === 0) return 1;
  const v = [...x];
  for (const g of gates) {
    const a = v[g.a]!;
    const b = g.b === undefined ? 0 : v[g.b]!;
    v.push(g.op === 'AND' ? a & b : g.op === 'OR' ? a | b : g.op === 'XOR' ? a ^ b : 1 - a);
  }
  return v[ell + gates.length - 1]!;
}

/** Multiplicative depth of the Boolean circuit (NOT is free; AND, OR, XOR cost one). */
export function boolDepth(ell: number, gates: readonly BoolGate[]): number {
  const d: number[] = Array(ell).fill(0);
  for (const g of gates) d.push(g.op === 'NOT' ? d[g.a]! : Math.max(d[g.a]!, d[g.b!]!) + 1);
  return gates.length === 0 ? 0 : d[ell + gates.length - 1]!;
}

export function compile(ell: number, gates: readonly BoolGate[]): ArithCircuit {
  validate(ell, gates);
  const out: ArithGate[] = [];
  const push = (g: ArithGate): number => {
    out.push(g);
    return ell + out.length - 1;
  };
  const map: number[] = Array.from({ length: ell }, (_, i) => i);
  const boolWires: number[] = [];
  for (const g of gates) {
    const a = map[g.a]!;
    let w: number;
    if (g.op === 'NOT') {
      w = push({ kind: 'shift', a: push({ kind: 'add', terms: [{ wire: a, coef: -1 }] }), c: 1 });
    } else {
      const b = map[g.b!]!;
      const p = push({ kind: 'mul', a, b });
      if (g.op === 'AND') w = p;
      else
        w = push({
          kind: 'add',
          terms: [
            { wire: a, coef: 1 },
            { wire: b, coef: 1 },
            { wire: p, coef: g.op === 'OR' ? -1 : -2 },
          ],
        });
    }
    map.push(w);
    boolWires.push(w);
  }
  if (gates.length === 0) {
    const output = push({ kind: 'zero' });
    return { ell, gates: out, policyWire: 'one', output, boolWires };
  }
  const policyWire = map[ell + gates.length - 1]!;
  const output = push({ kind: 'shift', a: push({ kind: 'add', terms: [{ wire: policyWire, coef: -1 }] }), c: 1 });
  return { ell, gates: out, policyWire, output, boolWires };
}

/** Plaintext value of every arithmetic wire (integers, not reduced). */
export function evalArith(c: ArithCircuit, x: readonly number[]): number[] {
  const v = [...x];
  for (const g of c.gates) {
    switch (g.kind) {
      case 'add':
        v.push(g.terms.reduce((s, t) => s + t.coef * v[t.wire]!, 0));
        break;
      case 'mul':
        v.push(v[g.a]! * v[g.b]!);
        break;
      case 'shift':
        v.push(v[g.a]! + g.c);
        break;
      case 'zero':
        v.push(0);
        break;
    }
  }
  return v;
}

/** Multiplicative depth of every arithmetic wire. */
export function arithDepths(c: ArithCircuit): number[] {
  const d: number[] = Array(c.ell).fill(0);
  for (const g of c.gates) {
    switch (g.kind) {
      case 'add':
        d.push(Math.max(0, ...g.terms.map((t) => d[t.wire]!)));
        break;
      case 'mul':
        d.push(Math.max(d[g.a]!, d[g.b]!) + 1);
        break;
      case 'shift':
        d.push(d[g.a]!);
        break;
      case 'zero':
        d.push(0);
        break;
    }
  }
  return d;
}

/** Parse "AND x1 x2; NOT g1; ..." used by the page's editor and the Challenge. */
export function parseGates(ell: number, text: string): BoolGate[] {
  const lines = text
    .split(/[;\n]/)
    .map((s) => s.trim())
    .filter((s) => s !== '');
  return lines.map((line, k) => {
    const parts = line.split(/[\s,()]+/).filter((s) => s !== '');
    const op = parts[0]?.toUpperCase();
    if (op !== 'AND' && op !== 'OR' && op !== 'XOR' && op !== 'NOT') {
      throw new CircuitError(`line ${k + 1}: "${parts[0] ?? ''}" is not AND, OR, XOR or NOT`);
    }
    const wires = parts.slice(1).map((p) => parseWire(ell, p, k));
    if (op === 'NOT' && wires.length !== 1) throw new CircuitError(`line ${k + 1}: NOT takes one input`);
    if (op !== 'NOT' && wires.length !== 2) throw new CircuitError(`line ${k + 1}: ${op} takes two inputs`);
    return op === 'NOT' ? { op, a: wires[0]! } : { op, a: wires[0]!, b: wires[1]! };
  });
}

function parseWire(ell: number, token: string, line: number): number {
  const m = /^([xg])(\d+)$/i.exec(token);
  if (!m) throw new CircuitError(`line ${line + 1}: "${token}" is not a wire (use x1..x${ell} or g1, g2, ...)`);
  const i = Number(m[2]);
  if (m[1]!.toLowerCase() === 'x') {
    if (i < 1 || i > ell) throw new CircuitError(`line ${line + 1}: there are only ${ell} attributes, x1..x${ell}`);
    return i - 1;
  }
  if (i < 1) throw new CircuitError(`line ${line + 1}: gates are numbered from g1`);
  return ell + i - 1;
}

export function formatGates(ell: number, gates: readonly BoolGate[]): string {
  return gates
    .map((g) => (g.op === 'NOT' ? `NOT ${wireName(ell, g.a)}` : `${g.op} ${wireName(ell, g.a)} ${wireName(ell, g.b!)}`))
    .join('\n');
}
