import { describe, expect, it } from 'vitest';
import { seededRandom } from '../lwe/rand';
import { createParityChallenge, parseCircuitBytes, runTrial, targetSet, wins, type TrialResult } from './parity-build';

const TREE = new Uint8Array([3, 0, 1, 3, 2, 3, 3, 4, 5]); // XOR x1 x2; XOR x3 x4; XOR g1 g2
const DEEP_SECOND = new Uint8Array([3, 0, 1, 3, 2, 4, 3, 3, 5]); // XOR x1 x2; XOR x3 g1; XOR x4 g2
const DEEP_FIRST = new Uint8Array([3, 0, 1, 3, 4, 2, 3, 5, 3]); // XOR x1 x2; XOR g1 x3; XOR g2 x4
const WRONG_SET = new Uint8Array([3, 0, 1, 3, 2, 3, 1, 4, 5]); // ... AND g1 g2

describe('Challenge target and format', () => {
  it('the target is odd parity: 8 of the 16 vectors', () => {
    const all = Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].map((b) => (i >> b) & 1));
    expect(all.filter(targetSet)).toHaveLength(8);
    expect(targetSet([1, 0, 0, 0])).toBe(true);
    expect(targetSet([1, 1, 0, 0])).toBe(false);
  });
  it('parses (op, a, b) triples and refuses malformed circuits', () => {
    expect(parseCircuitBytes(TREE)).toEqual([
      { op: 'XOR', a: 0, b: 1 },
      { op: 'XOR', a: 2, b: 3 },
      { op: 'XOR', a: 4, b: 5 },
    ]);
    expect(() => parseCircuitBytes(new Uint8Array([3, 0]))).toThrow(/3 bytes per gate/);
    expect(() => parseCircuitBytes(new Uint8Array([9, 0, 1]))).toThrow(/operation byte 9/);
    expect(() => parseCircuitBytes(new Uint8Array([4, 0, 1]))).toThrow(/NOT takes one input/);
    expect(() => parseCircuitBytes(new Uint8Array([1, 0, 4]))).toThrow(/cycle/);
    expect(() => parseCircuitBytes(new Uint8Array([1, 0, 1, 1, 2, 3]))).toThrow(/dangling/);
    expect(() => parseCircuitBytes(new Uint8Array(39).fill(1))).toThrow(/1 to 12 gates/);
  });
});

describe('Challenge checker on real trials', () => {
  it('the balanced tree wins; so does the chain with the deep wire first', () => {
    expect(wins(runTrial(parseCircuitBytes(TREE), seededRandom('ch-tree')))).toBe(true);
    expect(wins(runTrial(parseCircuitBytes(DEEP_FIRST), seededRandom('ch-first')))).toBe(true);
  });
  it('the same chain with the deep wire second loses on noise', () => {
    const r = runTrial(parseCircuitBytes(DEEP_SECOND), seededRandom('ch-second'));
    expect(r.filter((t) => !t.target).every((t) => !t.decrypted)).toBe(true);
    expect(r.filter((t) => t.target && !t.decrypted).length).toBeGreaterThan(0);
    expect(wins(r)).toBe(false);
  });
  it('a circuit for the wrong set loses even though it decrypts', () => {
    expect(wins(runTrial(parseCircuitBytes(WRONG_SET), seededRandom('ch-wrong')))).toBe(false);
  });
});

describe('Challenge win check: each condition can fail on its own', () => {
  const base: TrialResult[] = Array.from({ length: 16 }, (_, i) => {
    const x = [0, 1, 2, 3].map((b) => (i >> b) & 1);
    return { x, target: targetSet(x), decrypted: targetSet(x), noise: 1 };
  });
  it('accepts exactly the target set', () => expect(wins(base)).toBe(true));
  it('rejects a target vector that did not decrypt', () => {
    const r = base.map((t, i) => (i === 1 ? { ...t, decrypted: false } : t));
    expect(wins(r)).toBe(false);
  });
  it('rejects a non-target vector that decrypted', () => {
    const r = base.map((t, i) => (i === 0 ? { ...t, decrypted: true } : t));
    expect(wins(r)).toBe(false);
  });
  it('rejects an incomplete sweep', () => expect(wins(base.slice(0, 15))).toBe(false));
});

describe('the game wrapper', () => {
  it('parses, judges and records depth and noise', async () => {
    const game = createParityChallenge(seededRandom('game'));
    const out = await game.finish(game.parseResult(TREE));
    expect(out.won).toBe(true);
    expect(() => game.parseResult([3, 0, 1])).toThrow(/must return bytes/);
  });
});
