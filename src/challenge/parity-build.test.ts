import { describe, expect, it, vi } from 'vitest';
import pageHelpers from 'crypto-lab-hidden-bit/python-helpers?raw';
import decisions from '../../python/fixtures/decisions.json';
import kitHelpers from '../../python/labkit/helpers.py?raw';
import starter from '../../python/starters/build.py?raw';
import solution from '../../python/solutions/tree.py?raw';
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
    return { x, target: targetSet(x), accepted: targetSet(x), decrypted: targetSet(x), noise: targetSet(x) ? 1 : null };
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
  it('rejects a policy that accepts a non-target vector, even when that vector does not decrypt', () => {
    const r = base.map((t, i) => (i === 0 ? { ...t, accepted: true, noise: 2 ** 25 } : t));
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

  it('draws every trial from crypto.getRandomValues and never repeats one', async () => {
    const spy = vi.spyOn(crypto, 'getRandomValues');
    try {
      const noises = new Set<number>();
      for (let i = 0; i < 4; i++) {
        const game = createParityChallenge();
        const out = await game.finish(game.parseResult(TREE));
        expect(out.won).toBe(true);
        noises.add((out.record as Record<string, number>).worst_decryption_noise!);
      }
      expect(spy).toHaveBeenCalled();
      expect(noises.size).toBe(4);
    } finally {
      spy.mockRestore();
    }
  });
});

/** Fill a text of python/fixtures/decisions.json from the values that the game recorded. */
function filled(text: string, values: Record<string, number>): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
}

describe('page and kit decide alike (python/fixtures/decisions.json)', () => {
  for (const c of decisions.circuits) {
    it(`${c.id}: ${c.result}`, async () => {
      const game = createParityChallenge(seededRandom(`decision-${c.id}`));
      const out = await game.finish(game.parseResult(new Uint8Array(c.bytes)));
      const record = out.record as Record<string, number>;
      const words = decisions.results[c.result as keyof typeof decisions.results];
      expect(out.won).toBe(c.result === 'won');
      expect(out.title).toBe(words.title);
      expect(record).toMatchObject({
        gates: c.bytes.length / 3, depth: c.depth, odd_parity_accepted: c.accepted_odd, even_parity_accepted: c.accepted_even,
      });
      expect(out.detail).toBe(filled(words.detail, {
        depth: c.depth, accepted_odd: c.accepted_odd, accepted_even: c.accepted_even,
        noise: record.worst_decryption_noise!, decrypted: record.odd_parity_decrypted!,
      }));
      if (c.result !== 'wrong_policy') expect(record.worst_decryption_noise! < 2 ** 24).toBe(c.result === 'won');
    });
  }

  it('a policy that accepts everyone loses, though its noise lets only the odd vectors decrypt', async () => {
    const all = decisions.circuits.find((c) => c.accepted_odd === 8 && c.accepted_even === 8)!;
    const game = createParityChallenge(seededRandom('accept-all'));
    const out = await game.finish(game.parseResult(new Uint8Array(all.bytes)));
    expect(out.record).toMatchObject({ odd_parity_decrypted: 8, even_parity_decrypted: 0 });
    expect(out.won).toBe(false);
  });

  it('the kit has the page\'s helpers, and the starter does not contain the solution', () => {
    expect(kitHelpers).toBe(pageHelpers);
    const gates = (text: string): number[] => (text.match(/^ {8}(\d+, \d+, \d+),/gm) ?? []).flatMap((line) => line.match(/\d+/g)!.map(Number));
    expect(gates(starter)).toEqual([...DEEP_SECOND]);
    expect(gates(solution)).toEqual([...TREE]);
    expect(starter).not.toMatch(/tree|deep|second input|swap/i);
  });

  it('refuses the same answers with the same words, in the same order', () => {
    const refusal = (raw: unknown): string => {
      try {
        createParityChallenge(seededRandom('refusal')).parseResult(raw);
      } catch (cause) {
        return (cause as Error).message;
      }
      return 'accepted';
    };
    for (const c of decisions.refused) expect(refusal(new Uint8Array(c.bytes))).toBe(c.message);
    for (const value of decisions.not_bytes.values) expect(refusal(value)).toBe(decisions.not_bytes.message);
  });
});
