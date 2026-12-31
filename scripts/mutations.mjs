/**
 * Mutation check (template §4.1c).
 *
 * Every mutant changes one condition that owns a verdict, must change the
 * production build, and must be killed by its NAMED owning test. A mutant that
 * survives means a verdict on the page (or a Challenge result) could be wrong
 * with every test still green.
 *
 * Runs in an isolated copy of the repository so the working tree is never
 * touched. Unit-level owners run under Vitest. Page-level owners run the
 * claims suite against a fresh production build (CI=1 so Playwright never
 * reuses a server that is already listening).
 *
 *   node scripts/mutations.mjs            all mutants
 *   node scripts/mutations.mjs --unit     Vitest-owned mutants only
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const unitOnly = process.argv.includes('--unit');

/**
 * Each mutant: [name, edits, runner, test file, owner test name], where edits
 * is a list of [file, before, after] applied together.
 */
const MUTANTS = [
  // ── Gates ──────────────────────────────────────────────────────────────
  ['Eval_pk multiplies by G^-1(B_a) instead of G^-1(-B_a)', [['src/abe/eval.ts',
    'const r = gInv(scale(w[gate.a]!, -1));', 'const r = gInv(w[gate.a]!);']],
    'unit', 'src/abe/eval.test.ts', 'both sides agree on every B_w'],
  ['Eval_ct decomposes B_a instead of -B_a', [['src/abe/eval.ts',
    'for (let k = 0; k < ba.data.length; k++) negBa.data[k] = modq(-ba.data[k]!);', 'for (let k = 0; k < ba.data.length; k++) negBa.data[k] = modq(ba.data[k]!);']],
    'unit', 'src/abe/eval.test.ts', 'both sides agree on every B_w'],
  ['Eval_ct drops the v_b scaling of c_a', [['src/abe/eval.ts',
    'out[j] = modq(acc + vb * ca[j]!);', 'out[j] = modq(acc + ca[j]!);']],
    'unit', 'src/abe/eval.test.ts', 'both sides agree on every B_w'],
  ['NOT/constant shift drops -cG on the public side', [['src/abe/eval.ts',
    'w.push(sub(w[gate.a]!, scale(g, gate.c)));', 'w.push(w[gate.a]!);']],
    'unit', 'src/abe/eval.test.ts', 'the constant shift is public-key only'],

  // ── Decryption ─────────────────────────────────────────────────────────
  ['Dec skips the f(x) != 0 early return', [['src/abe/bgg.ts',
    'if (fValue(key, ct.x) !== 0 && !opts.force) return', 'if (false && fValue(key, ct.x) !== 0 && !opts.force) return']],
    'unit', 'src/abe/bgg.test.ts', 'Dec returns ⊥ before any arithmetic'],
  ['rounding threshold inverted', [['src/abe/bgg.ts',
    'bits: cv.map((x) => (Math.abs(x) >= QUARTER_Q ? 1 : 0))', 'bits: cv.map((x) => (Math.abs(x) < QUARTER_Q ? 1 : 0))']],
    'unit', 'src/abe/bgg.test.ts', 'the message comes back bit for bit'],

  // ── Keys ───────────────────────────────────────────────────────────────
  ['sampler made deterministic (no perturbation, plain bits, zero bottom block)', [
    ['src/lwe/trapdoor.ts', 'const p = perturbation(t, rng);', 'void perturbation; const p = new Float64Array(M);'],
    ['src/lwe/trapdoor.ts', 'const zi = 2 * sampleZ(rng, SIGMA_G / 2, -parity / 2) + parity;', 'const zi = parity;'],
    ['src/abe/bgg.ts', 'for (let k = 0; k < bottom.data.length; k++) bottom.data[k] = sampleZ(rng, sigma);', ''],
  ], 'unit', 'src/abe/bgg.test.ts', 'two keys for one f differ'],

  // ── The Challenge (Tier B: the win check) ──────────────────────────────
  ['Challenge: any matching vector wins', [['src/challenge/parity-build.ts',
    'results.every((r) => r.accepted === r.target && r.decrypted === r.target)', 'results.some((r) => r.accepted === r.target && r.decrypted === r.target)']],
    'unit', 'src/challenge/parity-build.test.ts', 'rejects a target vector that did not decrypt'],
  ['Challenge: incomplete sweep accepted', [['src/challenge/parity-build.ts',
    'results.length === 16 && results.every', 'results.length > 0 && results.every']],
    'unit', 'src/challenge/parity-build.test.ts', 'rejects an incomplete sweep'],
  ['Challenge: a policy that accepts everyone can win', [['src/challenge/parity-build.ts',
    'r.accepted === r.target && r.decrypted === r.target', 'r.decrypted === r.target']],
    'unit', 'src/challenge/parity-build.test.ts', 'a policy that accepts everyone loses'],
  ['Challenge: garbled messages count as decrypted', [['src/challenge/parity-build.ts',
    '!d.refused && d.bits!.every((b, j) => b === mu[j])', '!d.refused']],
    'unit', 'src/challenge/parity-build.test.ts', 'the same chain with the deep wire second loses on noise'],
  ['Challenge: the target is even parity', [['src/challenge/parity-build.ts',
    '% 2 === 1;', '% 2 === 0;']],
    'unit', 'src/challenge/parity-build.test.ts', 'the target is odd parity'],
  ['Challenge: every trial uses one fixed seed', [
    ['src/challenge/parity-build.ts', "import { secureRandom, type RandomSource }", "import { seededRandom, type RandomSource }"],
    ['src/challenge/parity-build.ts', 'rng: RandomSource = secureRandom): TrialResult[]', "rng: RandomSource = seededRandom('fixed')): TrialResult[]"],
    ['src/challenge/parity-build.ts', 'createParityChallenge(rng: RandomSource = secureRandom)', "createParityChallenge(rng: RandomSource = seededRandom('fixed'))"],
  ], 'unit', 'src/challenge/parity-build.test.ts', 'draws every trial from crypto.getRandomValues'],
  ['Challenge: a noise loss is reported as a wrong policy', [['src/challenge/parity-build.ts',
    'const rightPolicy = acceptedOdd === 8 && acceptedEven === 0;', 'const rightPolicy = acceptedOdd !== 8;']],
    'unit', 'src/challenge/parity-build.test.ts', 'chain, deep wire second, as in the starter: too_much_noise'],
  ['Challenge: a NOT gate ignores its third byte', [['src/challenge/parity-build.ts',
    'if (raw[k + 2] !== 0) throw', 'if (false) throw']],
    'unit', 'src/challenge/parity-build.test.ts', 'refuses the same answers with the same words'],

  // ── Page verdicts, owned by the claims suite ───────────────────────────
  ['page: key target uses D + B_f R_bot', [['src/abe/bgg.ts',
    'u[i] = modq(msk.pk.d.data[i * M + j]! - rest.data[i * M + j]!);', 'u[i] = modq(msk.pk.d.data[i * M + j]! + rest.data[i * M + j]!);']],
    'e2e', 'e2e/claims.spec.ts', 'every preset: truth set, depth'],
  ['page: decrypt exhibit encrypts under the wrong attributes', [['src/main.ts',
    'const { ct } = encrypt(sys.msk.pk, x, mu, rng);\n  const nonce', 'const { ct } = encrypt(sys.msk.pk, [1, 1, 1, 1], mu, rng);\n  const nonce']],
    'e2e', 'e2e/claims.spec.ts', 'every x is decrypted or refused as the policy says'],
  ['page: ladder variants swapped', [['src/main.ts',
    "lines.push(variant === 'second' ? `XOR ${fresh} ${deep}` : `XOR ${deep} ${fresh}`);", "lines.push(variant === 'second' ? `XOR ${deep} ${fresh}` : `XOR ${fresh} ${deep}`);"]],
    'e2e', 'e2e/claims.spec.ts', 'the deep wire first stays within budget'],
  ['page: binding attempt uses a key for g', [['src/main.ts',
    'const key = keygen(sys.msk, f, rng);\n  const mu = randomMessage(rng);\n  const { ct } = encrypt(sys.msk.pk, x, mu, rng);\n  const cg', 'const key = keygen(sys.msk, g, rng);\n  const mu = randomMessage(rng);\n  const { ct } = encrypt(sys.msk.pk, x, mu, rng);\n  const cg']],
    'e2e', 'e2e/claims.spec.ts', 'is blocked; B_g differs from B_f'],
];

const skipped = new Set(['.git', 'node_modules', 'dist', 'coverage', 'test-results', 'playwright-report', '__pycache__']);
const temporary = mkdtempSync(join(tmpdir(), 'circuit-gate-mutations-'));

function run(command, args, env = {}) {
  return spawnSync(command, args, {
    cwd: temporary,
    encoding: 'utf8',
    timeout: 900_000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
}

function artifactHash() {
  const dist = join(temporary, 'dist');
  const files = [];
  const walk = (d) => {
    for (const e of readdirSync(d).sort()) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (!p.endsWith('.map')) files.push(p);
    }
  };
  walk(dist);
  const h = createHash('sha256');
  for (const f of files) {
    h.update(relative(dist, f));
    h.update(readFileSync(f));
  }
  return h.digest('hex');
}

function build() {
  const r = run('npm', ['run', 'build']);
  if (r.status !== 0) throw new Error(`build failed\n${r.stdout}\n${r.stderr}`);
  return artifactHash();
}

function owner(runner, file, name) {
  return runner === 'unit'
    ? run('npx', ['vitest', 'run', file, '-t', name])
    : run('npx', ['playwright', 'test', '--project=claims', '--retries=0', '--reporter=line', file, '-g', name], { CI: '1' });
}

const evidence = { recordedAt: new Date().toISOString(), baselineArtifactSha256: '', mutants: [], restored: false, allKilled: false };

try {
  cpSync(root, temporary, {
    recursive: true,
    filter: (p) => !relative(root, p).split(/[\\/]/).some((part) => skipped.has(part)),
  });
  symlinkSync(join(root, 'node_modules'), join(temporary, 'node_modules'), 'dir');

  const selected = MUTANTS.filter((m) => !unitOnly || m[2] === 'unit');
  evidence.baselineArtifactSha256 = build();
  for (const [name, , runner, file, test] of selected) {
    const r = owner(runner, file, test);
    if (r.status !== 0) throw new Error(`baseline owner failed for "${name}" (${test})\n${r.stdout}\n${r.stderr}`);
  }
  console.log(`Baseline: ${selected.length} owners pass.`);

  for (const [name, edits, runner, testFile, test] of selected) {
    const originals = new Map();
    for (const [file] of edits) if (!originals.has(file)) originals.set(file, readFileSync(join(temporary, file), 'utf8'));
    try {
      const current = new Map(originals);
      for (const [file, before, after] of edits) {
        const text = current.get(file);
        if (text.split(before).length !== 2) throw new Error(`${name}: anchor must occur exactly once in ${file}: ${before}`);
        current.set(file, text.replace(before, after));
      }
      for (const [file, text] of current) writeFileSync(join(temporary, file), text);
      if (runner === 'e2e' && build() === evidence.baselineArtifactSha256) {
        throw new Error(`${name}: production build did not change`);
      }
      const r = owner(runner, testFile, test);
      const out = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, '');
      const killed = r.status !== 0 && out.includes(test.slice(0, 30));
      if (!killed) throw new Error(`SURVIVED: ${name} — owner "${test}" stayed green\n${out.slice(-4000)}`);
      evidence.mutants.push({ name, files: [...originals.keys()], owner: test, killed: true });
      console.log(`KILLED: ${name}  (${test})`);
    } finally {
      for (const [file, text] of originals) writeFileSync(join(temporary, file), text);
    }
  }

  evidence.restored = build() === evidence.baselineArtifactSha256;
  if (!evidence.restored) throw new Error('restoring the sources did not restore the build');
  evidence.allKilled = evidence.mutants.length === selected.length;
  if (!unitOnly) writeFileSync(join(root, 'mutation-evidence.json'), `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(`All ${selected.length} mutants killed; sources and build restored.`);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
