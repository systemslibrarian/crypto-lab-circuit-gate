/**
 * Randomness and discrete Gaussians.
 *
 * `secureRandom` draws from crypto.getRandomValues and is what the page uses.
 * `seededRandom` is a deterministic SHA-256 counter stream for tests and
 * pinned fixtures; it is labelled "NOT secure" wherever it appears.
 *
 * Seeded stream (documented so the Python model can reproduce it without
 * sharing code): block_i = SHA-256(UTF-8("crypto-lab-circuit-gate/seeded/" +
 * seed) || uint32_be(i)), i = 0, 1, 2, ...; bytes are consumed in order.
 * `uniformQ` reads 4 bytes big-endian and keeps the low 26 bits, which is
 * exactly uniform on [0, 2^26).
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { Q, TAIL } from './params';

export interface RandomSource {
  bytes(n: number): Uint8Array;
  /** Uniform on [0, q). */
  uniformQ(): number;
  /** Uniform on [0, 1), 53 bits. */
  unit(): number;
  readonly label: string;
}

function build(next: (n: number) => Uint8Array, label: string): RandomSource {
  return {
    label,
    bytes: next,
    uniformQ(): number {
      const b = next(4);
      return (((b[0]! << 24) >>> 0) + (b[1]! << 16) + (b[2]! << 8) + b[3]!) % Q;
    },
    unit(): number {
      // 53 bits: 5 from the first byte, 48 from the next six. Every partial
      // sum stays below 2^53, so the value is exact.
      const b = next(7);
      let v = b[0]! & 31;
      for (let i = 1; i < 7; i++) v = v * 256 + b[i]!;
      return v / 2 ** 53;
    },
  };
}

/** Buffered so that per-sample calls do not each hit getRandomValues. */
function secureStream(): (n: number) => Uint8Array {
  let pool = new Uint8Array(0);
  let at = 0;
  return (n: number): Uint8Array => {
    if (at + n > pool.length) {
      pool = crypto.getRandomValues(new Uint8Array(Math.max(65536, n)));
      at = 0;
    }
    const out = pool.slice(at, at + n);
    at += n;
    return out;
  };
}

export const secureRandom: RandomSource = build(secureStream(), 'crypto.getRandomValues');

export function seededRandom(seed: string): RandomSource {
  const prefix = new TextEncoder().encode(`crypto-lab-circuit-gate/seeded/${seed}`);
  let counter = 0;
  let pool = new Uint8Array(0);
  let at = 0;
  const next = (n: number): Uint8Array => {
    const out = new Uint8Array(n);
    let filled = 0;
    while (filled < n) {
      if (at >= pool.length) {
        const block = new Uint8Array(prefix.length + 4);
        block.set(prefix);
        new DataView(block.buffer).setUint32(prefix.length, counter++);
        pool = sha256(block);
        at = 0;
      }
      const take = Math.min(n - filled, pool.length - at);
      out.set(pool.subarray(at, at + take), filled);
      filled += take;
      at += take;
    }
    return out;
  };
  return build(next, `seeded (${seed}) — reproducible, NOT secure`);
}

/**
 * Discrete Gaussian on Z with centre c and standard deviation sigma, by
 * rejection from the uniform distribution on [c - TAIL*sigma, c + TAIL*sigma].
 * Randomised by construction; never a deterministic rounding.
 */
export function sampleZ(rng: RandomSource, sigma: number, c = 0): number {
  const lo = Math.ceil(c - TAIL * sigma);
  const hi = Math.floor(c + TAIL * sigma);
  const width = hi - lo + 1;
  const twoS2 = 2 * sigma * sigma;
  for (;;) {
    const x = lo + Math.floor(rng.unit() * width);
    const d = x - c;
    if (rng.unit() < Math.exp(-(d * d) / twoS2)) return x;
  }
}

/** Standard normal by Box–Muller, for the continuous part of the perturbation. */
export function normal(rng: RandomSource): number {
  let u = 0;
  while (u === 0) u = rng.unit();
  const v = rng.unit();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
