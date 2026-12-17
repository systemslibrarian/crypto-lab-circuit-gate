import { describe, it } from 'vitest';
import { decrypt, decryptionNoise, encrypt, keygen, randomMessage, setup } from './abe/bgg';
import { evalBool, parseGates } from './abe/circuit';
import { QUARTER_Q } from './lwe/params';
import { seededRandom } from './lwe/rand';

/**
 * The measurement behind the README's depth-budget table. Not part of
 * `npm test` (it takes a while); run with `npm run sweep`. Seeded, so it
 * reproduces: 6 master keys x 2 keys per circuit x the 8 authorised vectors.
 */
const CIRCUITS: Record<string, string> = {
  'ladder, deep wire second, depth 1': 'XOR x1 x2',
  'ladder, deep wire second, depth 2': 'XOR x1 x2; XOR x3 g1',
  'ladder, deep wire second, depth 3': 'XOR x1 x2; XOR x3 g1; XOR x4 g2',
  'ladder, deep wire second, depth 4': 'XOR x1 x2; XOR x3 g1; XOR x4 g2; XOR x1 g3',
  'ladder, deep wire first, depth 3': 'XOR x1 x2; XOR g1 x3; XOR g2 x4',
  'ladder, deep wire first, depth 4': 'XOR x1 x2; XOR g1 x3; XOR g2 x4; XOR g3 x1',
  'balanced XOR tree, depth 2': 'XOR x1 x2; XOR x3 x4; XOR g1 g2',
  '(x1 AND x2) OR (x3 AND x4), depth 2': 'AND x1 x2; AND x3 x4; OR g1 g2',
};

describe.runIf(process.env.SWEEP)('noise sweep', () => {
  it('prints failures and the largest noise as a fraction of q/4', () => {
    const rows: string[] = [];
    for (const [name, src] of Object.entries(CIRCUITS)) {
      const gates = parseGates(4, src);
      let fails = 0;
      let n = 0;
      let worst = 0;
      for (let rep = 0; rep < 6; rep++) {
        const rng = seededRandom(`sweep-${rep}`);
        const msk = setup(rng);
        for (let k = 0; k < 2; k++) {
          const key = keygen(msk, gates, rng);
          for (let i = 0; i < 16; i++) {
            const x = [0, 1, 2, 3].map((b) => (i >> b) & 1);
            if (evalBool(4, gates, x) !== 1) continue;
            const mu = randomMessage(rng);
            const d = decrypt(msk.pk, key, encrypt(msk.pk, x, mu, rng).ct);
            n++;
            worst = Math.max(worst, decryptionNoise(d.v!, mu) / QUARTER_Q);
            if (d.bits!.some((b, j) => b !== mu[j])) fails++;
          }
        }
      }
      rows.push(`| ${name} | ${fails} of ${n} | ${worst.toFixed(3)} |`);
    }
    console.log(['| Circuit | Failed decryptions | Largest noise / (q/4) |', '|---|---|---|', ...rows].join('\n'));
  });
});
