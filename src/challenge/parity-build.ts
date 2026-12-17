/**
 * Challenge (Build): write a policy circuit that authorises exactly the
 * attribute vectors with an odd number of ones, and that still decrypts at
 * these parameters.
 *
 * Every trial runs a fresh BGG+14 setup, compiles the submitted circuit,
 * issues a real key for f = 1 - P, then encrypts a fresh random message under
 * EVERY x in {0,1}^4 and decrypts each with that key. The trial is won only if
 * the 8 odd-parity vectors decrypt bit for bit and the other 8 do not.
 *
 * Serialized format: 3 bytes per gate, (op, a, b). op 1 = AND, 2 = OR,
 * 3 = XOR, 4 = NOT (b must be 0). Wires 0..3 are x1..x4; gate k (from 0)
 * writes wire 4 + k. The last gate is the policy P. 1 to 12 gates.
 */
import { createBudgetedGame, readBytes, type KitJudgement, type StudentGame } from 'crypto-lab-hidden-bit/experiments';
import { secureRandom, type RandomSource } from '../lwe/rand';
import { ELL } from '../lwe/params';
import { decrypt, decryptionNoise, encrypt, keygen, randomMessage, setup } from '../abe/bgg';
import { boolDepth, CircuitError, validate, type BoolGate, type BoolOp } from '../abe/circuit';

export const MAX_GATES = 12;
const OPS: Record<number, BoolOp> = { 1: 'AND', 2: 'OR', 3: 'XOR', 4: 'NOT' };

export function targetSet(x: readonly number[]): boolean {
  return x.reduce((s, v) => s + v, 0) % 2 === 1;
}

export function parseCircuitBytes(raw: Uint8Array): BoolGate[] {
  if (raw.length === 0 || raw.length % 3 !== 0 || raw.length > 3 * MAX_GATES) {
    throw new TypeError(`build_input() must return 3 bytes per gate, 1 to ${MAX_GATES} gates (got ${raw.length} bytes).`);
  }
  const gates: BoolGate[] = [];
  for (let k = 0; k < raw.length; k += 3) {
    const op = OPS[raw[k]!];
    if (!op) throw new TypeError(`gate ${k / 3 + 1}: operation byte ${raw[k]} is not 1 (AND), 2 (OR), 3 (XOR) or 4 (NOT).`);
    if (op === 'NOT') {
      if (raw[k + 2] !== 0) throw new TypeError(`gate ${k / 3 + 1}: NOT takes one input; its third byte must be 0.`);
      gates.push({ op, a: raw[k + 1]! });
    } else {
      gates.push({ op, a: raw[k + 1]!, b: raw[k + 2]! });
    }
  }
  try {
    validate(ELL, gates);
  } catch (e) {
    if (e instanceof CircuitError) throw new TypeError(e.message);
    throw e;
  }
  return gates;
}

export interface TrialResult {
  readonly x: number[];
  readonly target: boolean;
  readonly decrypted: boolean;
  readonly noise: number | null;
}

/** Run one complete fresh trial. */
export function runTrial(gates: readonly BoolGate[], rng: RandomSource = secureRandom): TrialResult[] {
  const msk = setup(rng);
  const key = keygen(msk, gates, rng);
  const out: TrialResult[] = [];
  for (let i = 0; i < 16; i++) {
    const x = [0, 1, 2, 3].map((b) => (i >> b) & 1);
    const mu = randomMessage(rng);
    const { ct } = encrypt(msk.pk, x, mu, rng);
    const d = decrypt(msk.pk, key, ct);
    const decrypted = !d.refused && d.bits!.every((b, j) => b === mu[j]);
    out.push({ x, target: targetSet(x), decrypted, noise: d.refused ? null : decryptionNoise(d.v!, mu) });
  }
  return out;
}

/** The win condition, on its own so that it can be mutated and tested. */
export function wins(results: readonly TrialResult[]): boolean {
  return results.length === 16 && results.every((r) => r.decrypted === r.target);
}

export function createParityChallenge(rng: RandomSource = secureRandom): StudentGame<BoolGate[]> {
  return createBudgetedGame<BoolGate[]>({
    budget: 0,
    methods: {},
    parseResult(raw: unknown): BoolGate[] {
      if (!(raw instanceof Uint8Array)) throw new TypeError('build_input() must return bytes.');
      return parseCircuitBytes(readBytes(raw, 'build_input()', { min: 3, max: 3 * MAX_GATES }));
    },
    judge(gates): KitJudgement {
      const results = runTrial(gates, rng);
      const won = wins(results);
      const authorised = results.filter((r) => r.target);
      const decryptedTargets = authorised.filter((r) => r.decrypted).length;
      const wrongOpen = results.filter((r) => !r.target && r.decrypted).length;
      const noises = results.flatMap((r) => (r.noise === null ? [] : [r.noise]));
      const worst = noises.length ? Math.max(...noises) : 0;
      return {
        won,
        title: won ? 'Exactly the odd-parity vectors decrypt' : 'Policy or noise check failed',
        detail: won
          ? `All 8 odd-parity vectors decrypted and the other 8 did not. Depth ${boolDepth(ELL, gates)}; worst decryption noise ${worst}.`
          : wrongOpen > 0
            ? `${wrongOpen} even-parity vector(s) decrypted: the circuit authorises the wrong set.`
            : `${decryptedTargets} of 8 odd-parity vectors decrypted. Wrong truth table, or the noise passed q/4 (worst ${worst}).`,
        record: {
          gates: gates.length,
          depth: boolDepth(ELL, gates),
          odd_parity_decrypted: decryptedTargets,
          even_parity_decrypted: wrongOpen,
          worst_decryption_noise: worst,
        },
      };
    },
  });
}
