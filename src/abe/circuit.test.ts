import { describe, expect, it } from 'vitest';
import {
  CircuitError,
  arithDepths,
  boolDepth,
  compile,
  evalArith,
  evalBool,
  formatGates,
  parseGates,
  validate,
  type BoolGate,
} from './circuit';

const ALL_X = Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].map((b) => (i >> b) & 1));

/** Truth tables written by hand from each fixture's meaning. */
const FIXTURES: [string, (x: number[]) => number][] = [
  ['NOT x1', (x) => 1 - x[0]!],
  ['AND x1 x2', (x) => x[0]! & x[1]!],
  ['OR x3 x4', (x) => x[2]! | x[3]!],
  ['XOR x1 x4', (x) => x[0]! ^ x[3]!],
  ['AND x1 x2; AND x3 x4; OR g1 g2', (x) => (x[0]! & x[1]!) | (x[2]! & x[3]!)],
  ['XOR x1 x2; XOR x3 x4; XOR g1 g2', (x) => x[0]! ^ x[1]! ^ x[2]! ^ x[3]!],
  ['XOR x1 x2; NOT g1', (x) => 1 - (x[0]! ^ x[1]!)],
  ['XOR x1 x1', () => 0],
];

describe('invariant 9: the convention f = 1 - P', () => {
  for (const [src, truth] of FIXTURES) {
    it(`${src.replace(/\n/g, '; ')}: f(x) = 0 exactly when P(x) = 1, over all 16 x`, () => {
      const gates = parseGates(4, src);
      const c = compile(4, gates);
      for (const x of ALL_X) {
        const p = truth(x);
        expect(evalBool(4, gates, x)).toBe(p);
        const v = evalArith(c, x);
        expect(v[c.output]).toBe(1 - p);
        expect(v[c.policyWire as number]).toBe(p);
      }
    });
  }
  it('the empty circuit is the constant policy P = 1 ("everyone"): f = 0 everywhere', () => {
    const c = compile(4, []);
    expect(c.policyWire).toBe('one');
    for (const x of ALL_X) expect(evalArith(c, x)[c.output]).toBe(0);
  });
  it('every intermediate Boolean wire stays in {0, 1}, so p = 1 for every product', () => {
    const gates = parseGates(4, 'XOR x1 x2; XOR x3 x4; OR g1 g2; AND g3 x1');
    const c = compile(4, gates);
    for (const x of ALL_X) {
      const v = evalArith(c, x);
      for (const g of c.gates) {
        if (g.kind === 'mul') {
          expect([0, 1]).toContain(v[g.a]);
          expect([0, 1]).toContain(v[g.b]);
        }
      }
    }
  });
});

describe('depth', () => {
  it('NOT is free; AND, OR and XOR cost one multiplicative level', () => {
    expect(boolDepth(4, parseGates(4, 'NOT x1'))).toBe(0);
    expect(boolDepth(4, parseGates(4, 'AND x1 x2'))).toBe(1);
    expect(boolDepth(4, parseGates(4, 'AND x1 x2; AND x3 x4; OR g1 g2'))).toBe(2);
    expect(boolDepth(4, parseGates(4, 'XOR x1 x2; XOR x3 g1; XOR x4 g2'))).toBe(3);
  });
  it('the arithmetic depth of f equals the Boolean depth of P', () => {
    for (const src of ['NOT x1', 'AND x1 x2', 'XOR x1 x2; XOR x3 g1; XOR x4 g2; NOT g3']) {
      const gates = parseGates(4, src);
      const c = compile(4, gates);
      expect(arithDepths(c)[c.output]).toBe(boolDepth(4, gates));
    }
  });
});

describe('fail closed at compile time', () => {
  const bad: [string, BoolGate[], RegExp][] = [
    ['a gate reading itself', [{ op: 'AND', a: 0, b: 4 }], /cycle/],
    ['a forward wire', [{ op: 'AND', a: 0, b: 5 }, { op: 'NOT', a: 4 }], /cycle or a forward wire/],
    ['a dangling wire', [{ op: 'AND', a: 0, b: 1 }, { op: 'AND', a: 2, b: 3 }], /dangling/],
    ['a two-input gate with one input', [{ op: 'AND', a: 0 }], /needs two inputs/],
    ['NOT with two inputs', [{ op: 'NOT', a: 0, b: 1 }], /one input/],
  ];
  for (const [name, gates, msg] of bad) {
    it(`refuses ${name}`, () => {
      expect(() => validate(4, gates)).toThrow(CircuitError);
      expect(() => validate(4, gates)).toThrow(msg);
    });
  }
  it('refuses an attribute the public key does not have (x5 with ell = 4)', () => {
    expect(() => parseGates(4, 'AND x1 x5')).toThrow(/only 4 attributes/);
  });
  it('refuses an unknown operation', () => {
    expect(() => parseGates(4, 'NAND x1 x2')).toThrow(/not AND, OR, XOR or NOT/);
  });
  it('round-trips the text format', () => {
    const src = 'XOR x1 x2\nNOT g1\nAND g2 x3';
    expect(formatGates(4, parseGates(4, src))).toBe(src);
  });
});
