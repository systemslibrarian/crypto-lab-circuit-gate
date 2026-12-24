/**
 * Circuit Gate — page wiring.
 *
 * Rules the claims suite tests:
 *  1. EVERY NUMBER IS FROM THIS RUN: sizes, noise, bit errors and timings come
 *     from real objects; the only formulas shown are labelled as the papers'.
 *  2. A RESULT RETIRES WHEN ITS INPUTS CHANGE, and says so. Re-entering the
 *     same value is a no-op. A key that is withdrawn retires what used it.
 *  3. THE TWO SIDES ARE COMPUTED SEPARATELY: Eval_pk against Eval_ct,
 *     (A | B_f) R_f against D, the policy's truth table against decryption.
 */
import './styles.css';
import {
  decrypt,
  decryptionNoise,
  encrypt,
  fValue,
  keyImage,
  keygen,
  randomMessage,
  setup,
  wireNoise,
  type Key,
  type MasterKey,
} from './abe/bgg';
import {
  CircuitError,
  boolDepth,
  compile,
  evalArith,
  evalBool,
  parseGates,
  type BoolGate,
} from './abe/circuit';
import { evalCt, evalPk } from './abe/eval';
import { equal, matInfNorm } from './lwe/matrix';
import { D_MAX, ELL, LOG_Q, M, MBAR, N, NK, Q, QUARTER_Q } from './lwe/params';
import { secureRandom } from './lwe/rand';
import { openRecord, sealRecord } from './record';
import { byId, errorNote, esc, kv, ms, retiredNote, verdict } from './ui/dom';
import { mountCircuitChallenge } from './student-challenge';
import { mountExhibitStrip } from './ui/exhibit-strip';

const rng = secureRandom;

/* ------------------------------------------------------------------ */
/* Shared state and helpers                                            */
/* ------------------------------------------------------------------ */

let system: { msk: MasterKey; id: number; setupMs: number } | null = null;
let systemCount = 0;

function ensureSystem(): { msk: MasterKey; id: number; setupMs: number } {
  if (!system) {
    const t = performance.now();
    const msk = setup(rng);
    system = { msk, id: ++systemCount, setupMs: performance.now() - t };
  }
  return system;
}

interface ExhibitState {
  snapshot: string | null;
  shown: boolean;
}
const states: Record<string, ExhibitState> = {};
const state = (id: string): ExhibitState => (states[id] ??= { snapshot: null, shown: false });

function snapshotOf(section: HTMLElement): string {
  const parts: string[] = [];
  section.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea').forEach((el) => {
    parts.push(el instanceof HTMLInputElement && el.type === 'checkbox' ? `${el.id}=${el.checked}` : `${el.id}=${el.value}`);
  });
  return parts.join('|');
}

/** Inputs as they were when a run started; a result computed from them is
 * shown only if they are still the same when it finishes. */
const started: Record<string, string> = {};

function begin(id: string): void {
  started[id] = snapshotOf(byId(`ex-${id}`));
}

function showResult(id: string, html: string): void {
  const st = state(id);
  const now = snapshotOf(byId(`ex-${id}`));
  if (started[id] !== undefined && started[id] !== now) {
    delete started[id];
    st.shown = false;
    byId(`${id}-result`).innerHTML = retiredNote('An input', 'the button');
    return;
  }
  delete started[id];
  st.snapshot = now;
  st.shown = true;
  byId(`${id}-result`).innerHTML = html;
}

const retireHooks: Record<string, () => void> = {};

function retire(id: string, what: string, button: string): void {
  const st = state(id);
  if (!st.shown) return;
  st.shown = false;
  byId(`${id}-result`).innerHTML = retiredNote(what, button);
  retireHooks[id]?.();
}

function wireRetirement(id: string, what: string, button: string): void {
  const section = byId(`ex-${id}`);
  const onChange = (): void => {
    if (!state(id).shown) return;
    if (snapshotOf(section) === state(id).snapshot) return; // no-op guard
    retire(id, what, button);
  };
  section.addEventListener('input', onChange);
  section.addEventListener('change', onChange);
}

function working(id: string, text: string): void {
  byId(`${id}-result`).innerHTML = `<p class="working" data-field="working">${esc(text)}</p>`;
}

/** Let the browser paint the "working" line before a long synchronous step. */
const frame = (): Promise<void> => new Promise((r) => setTimeout(r, 30));

function section(id: string, kicker: string, title: string, lede: string, controls: string, extra = ''): string {
  return (
    `<section class="exhibit" id="ex-${id}" aria-labelledby="${id}-h">` +
    `<p class="exhibit-kicker">${esc(kicker)}</p>` +
    `<h2 id="${id}-h">${esc(title)}</h2>` +
    `<p class="lede">${lede}</p>` +
    controls +
    `<div class="result" id="${id}-result" role="status" aria-live="polite"></div>` +
    extra +
    `</section>`
  );
}

function bitBoxes(prefix: string, legend: string, on: number[]): string {
  return (
    `<fieldset class="field"><legend>${esc(legend)}</legend><div class="check-row">` +
    [1, 2, 3, 4]
      .map((i) => `<label><input type="checkbox" id="${prefix}${i}"${on.includes(i) ? ' checked' : ''}> x${i}</label>`)
      .join('') +
    `</div></fieldset>`
  );
}

function readBits(prefix: string): number[] {
  return [1, 2, 3, 4].map((i) => (byId<HTMLInputElement>(`${prefix}${i}`).checked ? 1 : 0));
}

function selectField(id: string, label: string, options: readonly (readonly [string, string])[], value: string): string {
  return (
    `<div class="field"><label for="${id}">${esc(label)}</label><select id="${id}">` +
    options.map(([v, t]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(t)}</option>`).join('') +
    `</select></div>`
  );
}

const bitString = (x: readonly number[]): string => x.join('');
const firstEntries = (data: ArrayLike<number>, k: number): string =>
  Array.from({ length: k }, (_, i) => String(data[i])).join(', ') + ', …';

function wrongBits(a: readonly number[], b: readonly number[]): number {
  return a.reduce((s, v, j) => s + (v === b[j] ? 0 : 1), 0);
}

function pct(noise: number): string {
  return `${((noise / QUARTER_Q) * 100).toFixed(noise < QUARTER_Q / 100 ? 2 : 1)}%`;
}

const ALL_X = Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].map((b) => (i >> b) & 1));

/* ------------------------------------------------------------------ */
/* Exhibit 1 — attributes become matrices                              */
/* ------------------------------------------------------------------ */

function renderAttributes(): string {
  return section(
    'attributes',
    'EXHIBIT 1',
    'Attributes become matrices',
    'Each attribute x<sub>i</sub> gets a public matrix B<sub>i</sub>. Encryption is LWE under ' +
      '<code>H = (A | x₁G + B₁ | … | x₄G + B₄)</code>: the ciphertext piece for attribute i is about ' +
      '<code>(x_i·G + B_i)ᵀs</code> plus a little noise, so it carries its bit inside the matrix it is encrypted under. ' +
      'Attributes are public in key-policy ABE; what stays hidden is the message.',
    `<div class="controls">${bitBoxes('at-x', 'Attributes x', [1, 3])}</div>` +
      `<div class="controls"><button class="btn btn-primary" type="button" id="attributes-run">Encrypt under these attributes</button></div>`,
  );
}

async function runAttributes(): Promise<void> {
  begin('attributes');
  working('attributes', 'Setting up and encrypting…');
  await frame();
  const sys = ensureSystem();
  const x = readBits('at-x');
  const mu = randomMessage(rng);
  const t = performance.now();
  const { ct, witness } = encrypt(sys.msk.pk, x, mu, rng);
  const encMs = performance.now() - t;
  const rows = x
    .map((xi, i) => {
      const right = wireNoise(ct.cs[i]!, xi, sys.msk.pk.bs[i]!, witness.s);
      const wrong = wireNoise(ct.cs[i]!, 1 - xi, sys.msk.pk.bs[i]!, witness.s);
      return { i, xi, right, wrong, ok: right < QUARTER_Q / 64 && wrong > QUARTER_Q };
    });
  const allCommit = rows.every((r) => r.ok);
  showResult(
    'attributes',
    `<div class="verdict-row">${verdict('pieces-commit', allCommit ? 'ok' : 'fail', allCommit ? 'Every piece sits close to its own bit’s matrix, far from the other' : 'A piece does not match its attribute')}</div>` +
      kv([
        ['master key', `#${sys.id}, set up in ${ms(sys.setupMs)} (n = ${N}, m = ${M}, q = 2^${LOG_Q})`],
        ['H', `<span data-field="h-shape">${N} × ${(ELL + 1) * M}</span> (A and four blocks of ${N} × ${M})`],
        ['ciphertext', `<span data-field="ct-entries">${ct.cIn.length + ct.cs.reduce((s, c) => s + c.length, 0) + ct.cOut.length}</span> entries of Z_q: c_in, c_1…c_4 and c_out, ${M} each`],
        ['c_1 begins', `<span class="vector">${esc(firstEntries(ct.cs[0]!, 4))}</span>`],
        ['encryption time', ms(encMs)],
      ]) +
      `<div class="table-scroll" tabindex="0" role="region" aria-label="Each piece against its attribute"><table>` +
      `<caption>Witness check (the page knows s): ‖c_i − (v·G + B_i)ᵀs‖∞ for the true bit and the other bit</caption>` +
      `<thead><tr><th scope="col">Attribute</th><th scope="col">x_i</th><th scope="col">with v = x_i</th><th scope="col">with v = 1 − x_i</th></tr></thead><tbody>` +
      rows.map((r) => `<tr><th scope="row">x${r.i + 1}</th><td>${r.xi}</td><td data-field="right-${r.i + 1}">${r.right}</td><td>${r.wrong.toLocaleString('en-US')}</td></tr>`).join('') +
      `</tbody></table></div>` +
      `<p>The small numbers are the noise <code>S_iᵀe₀</code>. The S<sub>i</sub> are random ±1 matrices; correctness would work without them, ` +
      `but BGG+14’s security proof needs the noise in exactly this shape so its simulator can answer key queries.</p>`,
  );
}

/* ------------------------------------------------------------------ */
/* Exhibit 2 — one gate at a time                                      */
/* ------------------------------------------------------------------ */

const ATTR_OPTIONS: [string, string][] = [
  ['0', 'x1'],
  ['1', 'x2'],
  ['2', 'x3'],
  ['3', 'x4'],
];

function renderGate(): string {
  return section(
    'gate',
    'EXHIBIT 2',
    'One gate at a time',
    '<strong>Eval_pk</strong> combines public matrices only; <strong>Eval_ct</strong> combines ciphertext pieces and needs the ' +
      'attribute values. A multiplication uses <code>R = G⁻¹(−B_a)</code>, a matrix of bits: ' +
      '<code>B = B_b·R</code> and <code>c = Rᵀc_b + v_b·c_a</code>. So the second input’s noise is multiplied by R, and the first input’s ' +
      'only by its partner’s value. The two sides are computed by separate code and compared.',
    `<div class="controls">${selectField('gt-op', 'Gate', [['add', 'add: a + b'], ['mul', 'multiply: a · b']], 'mul')}` +
      selectField('gt-a', 'First input a', ATTR_OPTIONS, '0') +
      selectField('gt-b', 'Second input b', ATTR_OPTIONS, '1') +
      `</div><div class="controls">${bitBoxes('gt-x', 'Attribute values', [1, 2])}</div>` +
      `<div class="controls"><button class="btn btn-primary" type="button" id="gate-run">Evaluate both sides</button></div>`,
  );
}

async function runGate(): Promise<void> {
  begin('gate');
  const op = byId<HTMLSelectElement>('gt-op').value as 'add' | 'mul';
  const a = Number(byId<HTMLSelectElement>('gt-a').value);
  const b = Number(byId<HTMLSelectElement>('gt-b').value);
  if (a === b) {
    showResult('gate', errorNote('gate-input', 'Choose two different attributes for a and b.'));
    return;
  }
  working('gate', 'Encrypting and evaluating…');
  await frame();
  const sys = ensureSystem();
  const x = readBits('gt-x');
  const { ct, witness } = encrypt(sys.msk.pk, x, randomMessage(rng), rng);
  const circuit = {
    ell: ELL,
    gates: [op === 'add' ? { kind: 'add' as const, terms: [{ wire: a, coef: 1 }, { wire: b, coef: 1 }] } : { kind: 'mul' as const, a, b }],
    policyWire: ELL,
    output: ELL,
    boolWires: [ELL],
  };
  const pk = evalPk(circuit, sys.msk.pk.bs);
  const ctSide = evalCt(circuit, x, sys.msk.pk.bs, ct.cs);
  const vals = evalArith(circuit, x);
  const same = equal(pk[ELL]!, ctSide.bs[ELL]!);
  const nA = wireNoise(ct.cs[a]!, x[a]!, sys.msk.pk.bs[a]!, witness.s);
  const nB = wireNoise(ct.cs[b]!, x[b]!, sys.msk.pk.bs[b]!, witness.s);
  const nG = wireNoise(ctSide.cs[ELL]!, vals[ELL]!, pk[ELL]!, witness.s);
  const homo = nG < QUARTER_Q / 64;
  showResult(
    'gate',
    `<div class="verdict-row">` +
      verdict('pk-ct-agree', same ? 'ok' : 'fail', same ? 'Eval_pk and Eval_ct reach the same matrix' : 'The two sides disagree') +
      verdict('homomorphism', homo ? 'ok' : 'fail', homo ? `c_g is an encryption of ${vals[ELL]} under B_g` : 'c_g is not close to (v·G + B_g)ᵀs') +
      `</div>` +
      kv([
        ['value v_g', `<span data-field="gate-value">${vals[ELL]}</span>`],
        ['B_g begins (Eval_pk)', `<span class="vector">${esc(firstEntries(pk[ELL]!.data, 4))}</span>`],
        ['noise of a, of b', `<span data-field="noise-a">${nA}</span>, <span data-field="noise-b">${nB}</span>`],
        ['noise of the gate output', `<span data-field="noise-g">${nG.toLocaleString('en-US')}</span>`],
      ]) +
      (op === 'mul'
        ? `<p>R has up to ${NK} ones in each column, so <code>Rᵀe_b</code> adds up to ${NK} of b’s noise entries, while a’s noise is ` +
          `multiplied by v_b = ${x[b]}. Swap a and b, or compose gates, and watch which side grows (Exhibit 6 does this to depth).</p>`
        : `<p>An addition just adds the noise. This lab’s weights are small (±1, −2), so it scales directly; BGG+14 multiply each input by ` +
          `<code>G⁻¹(α_i G)</code> instead, which allows any weight in Z_q at a cost of about m in noise.</p>`),
  );
}

/* ------------------------------------------------------------------ */
/* Exhibit 3 — build a policy circuit                                  */
/* ------------------------------------------------------------------ */

const PRESETS: [string, string, string][] = [
  ['two-of-two', 'x1 AND x2', 'AND x1 x2'],
  ['either-pair', '(x1 AND x2) OR (x3 AND x4)', 'AND x1 x2\nAND x3 x4\nOR g1 g2'],
  ['not-x4', 'x1 AND NOT x4', 'NOT x4\nAND x1 g1'],
  ['parity', 'odd parity (balanced tree)', 'XOR x1 x2\nXOR x3 x4\nXOR g1 g2'],
  ['everyone', 'empty circuit: everyone', ''],
  ['no-one', 'x1 XOR x1: no one', 'XOR x1 x1'],
];

let currentKey: { key: Key; systemId: number; gates: BoolGate[] } | null = null;

function renderPolicy(): string {
  return section(
    'policy',
    'EXHIBIT 3',
    'Build a policy circuit',
    'Write the policy P one gate per line: <code>AND</code>, <code>OR</code>, <code>XOR</code> on two wires, <code>NOT</code> on one. ' +
      'Wires are x1…x4 and g1, g2, … for earlier gates; the last gate is P. The key is for <code>f = 1 − P</code>: BGG+14 decrypt when ' +
      'f(x) = 0. The authority computes <code>B_f = Eval_pk(f)</code> and samples a short <code>R_f</code> with ' +
      '<code>(A | B_f)·R_f = D</code>, using the trapdoor of A.',
    `<div class="controls">${selectField('pol-preset', 'Start from', PRESETS.map(([v, t]) => [v, t] as [string, string]), 'either-pair')}</div>` +
      `<div class="controls"><div class="field"><label for="pol-gates">Gates</label><textarea id="pol-gates" spellcheck="false">${esc(PRESETS[1]![2])}</textarea></div></div>` +
      `<div class="controls"><button class="btn btn-primary" type="button" id="policy-run">Compile and issue a key</button>` +
      `<button class="btn" type="button" id="policy-second" disabled>Issue a second key for this policy</button></div>`,
  );
}

async function runPolicy(): Promise<void> {
  begin('policy');
  let gates: BoolGate[];
  try {
    gates = parseGates(ELL, byId<HTMLTextAreaElement>('pol-gates').value);
    compile(ELL, gates);
  } catch (e) {
    showResult('policy', errorNote('policy-input', e instanceof CircuitError ? e.message : String(e)));
    setKey(null);
    return;
  }
  working('policy', 'Sampling the key with the trapdoor…');
  await frame();
  const sys = ensureSystem();
  const t = performance.now();
  const key = keygen(sys.msk, gates, rng);
  const kMs = performance.now() - t;
  const image = keyImage(sys.msk.pk, key);
  const solves = equal(image, sys.msk.pk.d);
  const truth = ALL_X.filter((x) => evalBool(ELL, gates, x) === 1);
  const depth = boolDepth(ELL, gates);
  const label = truth.length === 16 ? ' (everyone)' : truth.length === 0 ? ' (no one)' : '';
  const bound = 12 * key.sigma;
  const largest = Math.max(matInfNorm(key.top), matInfNorm(key.bottom));
  showResult(
    'policy',
    `<div class="verdict-row">${verdict('key-equation', solves ? 'ok' : 'fail', solves ? '(A | B_f)·R_f = D, every entry' : '(A | B_f)·R_f ≠ D')}` +
      (depth > D_MAX ? verdict('beyond-budget', 'alarm', `Depth ${depth}: beyond this lab’s budget of ${D_MAX}`) : '') +
      `</div>` +
      kv([
        ['P holds for', `<span class="bits" data-field="truth">${truth.length ? truth.map(bitString).join(' ') : 'none'}</span>${label} (x1x2x3x4)`],
        ['depth of P', `<span data-field="depth">${depth}</span> multiplicative level(s)`],
        ['arithmetic gates in f', String(compile(ELL, gates).gates.length)],
        ['B_f begins', `<span class="vector">${esc(firstEntries(key.bF.data, 4))}</span>`],
        ['(A | B_f)·R_f begins', `<span class="vector" data-field="image">${esc(firstEntries(image.data, 4))}</span>`],
        ['D begins', `<span class="vector" data-field="d">${esc(firstEntries(sys.msk.pk.d.data, 4))}</span>`],
        ['R_f', `<span data-field="key-shape">${2 * M} × ${M}</span> integers, largest |entry| ${largest} (tail bound ${Math.round(bound)})`],
        ['sampling time', ms(kMs)],
      ]) +
      `<p>R_f has the same shape for every policy: BGG+14’s keys depend on the depth (through the parameters), not on the circuit’s size.</p>`,
  );
  setKey({ key, systemId: sys.id, gates });
}

async function runPolicySecond(): Promise<void> {
  if (!currentKey) return;
  const sys = ensureSystem();
  const second = keygen(sys.msk, currentKey.gates, rng);
  const differ = !equal(second.top, currentKey.key.top) || !equal(second.bottom, currentKey.key.bottom);
  const solves = equal(keyImage(sys.msk.pk, second), sys.msk.pk.d);
  byId('policy-result').insertAdjacentHTML(
    'beforeend',
    `<div class="verdict-row">${verdict('keys-differ', differ && solves ? 'ok' : 'fail', differ && solves ? 'A second key for the same policy differs and also solves the equation' : 'The second key is identical or wrong')}</div>` +
      `<p>The sampler is randomised. Plain rounding with the trapdoor, as in GGH, would give keys whose shape leaks the trapdoor; ` +
      `see the GGH Trapdoor lab. At this size the output distribution is not verified to be the one the proofs need.</p>`,
  );
}

function setKey(k: typeof currentKey): void {
  currentKey = k;
  byId<HTMLButtonElement>('policy-second').disabled = k === null;
  retire('decrypt', 'The key it used', 'Encrypt and decrypt');
}

/* ------------------------------------------------------------------ */
/* Exhibit 4 — decrypt                                                 */
/* ------------------------------------------------------------------ */

let lastUnauthorised: { ct: ReturnType<typeof encrypt>['ct']; mu: number[]; rec: Awaited<ReturnType<typeof sealRecord>> } | null = null;

function renderDecrypt(): string {
  return section(
    'decrypt',
    'EXHIBIT 4',
    'Decrypt',
    'Encrypt a record under attribute values x and decrypt it with the key from Exhibit 3. When f(x) ≠ 0, BGG+14’s Dec outputs ⊥ before ' +
      'doing any arithmetic. The second button runs the arithmetic anyway, to show what the key would produce.',
    `<div class="controls">${bitBoxes('dc-x', 'Record attributes x', [1, 2])}</div>` +
      `<div class="controls"><button class="btn btn-primary" type="button" id="decrypt-run">Encrypt and decrypt</button>` +
      `<button class="btn" type="button" id="decrypt-force" disabled>Run the arithmetic anyway</button></div>`,
  );
}

async function runDecrypt(): Promise<void> {
  begin('decrypt');
  if (!currentKey) {
    showResult('decrypt', errorNote('no-key', 'Issue a key in Exhibit 3 first.'));
    return;
  }
  working('decrypt', 'Encrypting and decrypting…');
  await frame();
  const sys = ensureSystem();
  const x = readBits('dc-x');
  const mu = randomMessage(rng);
  const { ct } = encrypt(sys.msk.pk, x, mu, rng);
  const nonce = rng.bytes(12);
  const rec = await sealRecord(mu, 'Ward 4 night roster', 'circuit-gate/decrypt', nonce);
  const f = fValue(currentKey.key, x);
  const d = decrypt(sys.msk.pk, currentKey.key, ct);
  byId<HTMLButtonElement>('decrypt-force').disabled = !d.refused;
  if (d.refused) {
    lastUnauthorised = { ct, mu, rec };
    showResult(
      'decrypt',
      `<div class="verdict-row">${verdict('refused', 'ok', `Correctly refused: f(${bitString(x)}) = ${f}, so Dec returns ⊥`)}</div>` +
        `<p>No arithmetic ran. That is BGG+14 §4.4’s first step, not this lab’s choice.</p>`,
    );
    return;
  }
  lastUnauthorised = null;
  const errors = wrongBits(d.bits!, mu);
  const noise = decryptionNoise(d.v!, mu);
  const opened = await openRecord(d.bits!, rec);
  showResult(
    'decrypt',
    `<div class="verdict-row">${verdict('decrypted', errors === 0 ? 'ok' : 'fail', errors === 0 ? `Decrypted: f(${bitString(x)}) = 0, all ${M} bits recovered` : `${errors} of ${M} bits wrong`)}</div>` +
      kv([
        ['bits wrong', `<span data-field="wrong-bits">${errors}</span> of ${M}`],
        ['decryption noise', `<span data-field="dec-noise">${noise.toLocaleString('en-US')}</span> (${pct(noise)} of the q/4 margin)`],
        ['record', opened === null ? '<span data-field="record">refused: the GCM tag did not verify</span>' : `<span data-field="record">${esc(opened)}</span>`],
      ]),
  );
}

async function runDecryptForce(): Promise<void> {
  if (!currentKey || !lastUnauthorised) return;
  const sys = ensureSystem();
  const { ct, mu, rec } = lastUnauthorised;
  const d = decrypt(sys.msk.pk, currentKey.key, ct, { force: true });
  const errors = wrongBits(d.bits!, mu);
  const opened = await openRecord(d.bits!, rec);
  byId<HTMLButtonElement>('decrypt-force').disabled = true;
  byId('decrypt-result').insertAdjacentHTML(
    'beforeend',
    `<div class="verdict-row">${verdict('forced-garbage', errors > M / 5 && opened === null ? 'ok' : 'fail', errors > M / 5 ? 'Blocked: the forced arithmetic gives garbage' : 'The forced arithmetic recovered the message')}</div>` +
      kv([
        ['bits wrong', `<span data-field="forced-wrong">${errors}</span> of ${M} (chance is about half)`],
        ['record', opened === null ? '<span data-field="forced-record">refused: the GCM tag did not verify</span>' : esc(opened)],
      ]),
  );
}

/* ------------------------------------------------------------------ */
/* Exhibit 5 — binding and collusion                                   */
/* ------------------------------------------------------------------ */

const BIND_F = 'AND x1 x2';

function renderBinding(): string {
  return section(
    'binding',
    'EXHIBIT 5',
    'Pick your own circuit, and collude',
    `You hold a key for <code>P = ${BIND_F}</code>. The record’s attributes do not satisfy it. Eval_ct is public, so you can re-key the ` +
      'ciphertext to any circuit g you like, including one that the record satisfies. BGG+14 §1.1 point out that a key for the public ' +
      'key 0 alone would be “completely insecure” for exactly this reason; the real key is bound to <code>B_f</code>. ' +
      'This lab does not build that insecure strawman; it runs the real key on your g.',
    `<div class="controls"><div class="field"><label for="bd-g">Your circuit g (the record must satisfy it)</label><textarea id="bd-g" spellcheck="false">AND x3 x4</textarea></div>` +
      bitBoxes('bd-x', 'Record attributes x', [3, 4]) +
      `</div><div class="controls"><button class="btn btn-primary" type="button" id="binding-run">Try the key on c_g</button></div>`,
    `<h3>Two colluders</h3><p>One user holds a key for <code>AND x1 x2</code>, another for <code>AND x3 x4</code>; the record has ` +
      `x = 1010, which satisfies neither. They try each key on the other’s re-keyed ciphertext, and then the sum of their keys. ` +
      `These are two attempts, not a proof of collusion resistance.</p>` +
      `<div class="controls"><button class="btn btn-primary" type="button" id="collusion-run">Run both attempts</button></div>` +
      `<div class="result" id="collusion-result" role="status" aria-live="polite"></div>`,
  );
}

async function runBinding(): Promise<void> {
  begin('binding');
  let g: BoolGate[];
  try {
    g = parseGates(ELL, byId<HTMLTextAreaElement>('bd-g').value);
    compile(ELL, g);
  } catch (e) {
    showResult('binding', errorNote('binding-input', e instanceof CircuitError ? e.message : String(e)));
    return;
  }
  const x = readBits('bd-x');
  const f = parseGates(ELL, BIND_F);
  if (evalBool(ELL, f, x) === 1) {
    showResult('binding', errorNote('binding-input', `x = ${bitString(x)} already satisfies ${BIND_F}; pick attributes your key does not cover.`));
    return;
  }
  if (evalBool(ELL, g, x) !== 1) {
    showResult('binding', errorNote('binding-input', `Your g does not hold on x = ${bitString(x)}, so c_g would not decrypt for anyone. Pick g with g(x) = 1.`));
    return;
  }
  working('binding', 'Issuing the key and re-keying the ciphertext…');
  await frame();
  const sys = ensureSystem();
  const key = keygen(sys.msk, f, rng);
  const mu = randomMessage(rng);
  const { ct } = encrypt(sys.msk.pk, x, mu, rng);
  const cg = compile(ELL, g);
  const ev = evalCt(cg, x, sys.msk.pk.bs, ct.cs);
  const bG = ev.bs[cg.output]!;
  const differ = !equal(bG, key.bF);
  const d = decrypt(sys.msk.pk, key, ct, { force: true, cF: ev.cs[cg.output]! });
  const errors = wrongBits(d.bits!, mu);
  const rec = await sealRecord(mu, 'pharmacy order', 'circuit-gate/binding', rng.bytes(12));
  const opened = await openRecord(d.bits!, rec);
  const blocked = differ && errors > M / 5 && opened === null;
  showResult(
    'binding',
    `<div class="verdict-row">${verdict('binding-blocked', blocked ? 'ok' : 'fail', blocked ? 'Blocked: the key is bound to B_f, not to your B_g' : 'The key opened a re-keyed ciphertext')}</div>` +
      kv([
        ['B_g begins', `<span class="vector">${esc(firstEntries(bG.data, 4))}</span>`],
        ['B_f begins', `<span class="vector">${esc(firstEntries(key.bF.data, 4))}</span>`],
        ['B_g = B_f?', `<span data-field="bg-equals-bf">${differ ? 'no' : 'yes'}</span>`],
        ['bits wrong', `<span data-field="binding-wrong">${errors}</span> of ${M}`],
        ['record', opened === null ? 'refused: the GCM tag did not verify' : esc(opened)],
      ]),
  );
}

async function runCollusion(): Promise<void> {
  byId('collusion-result').innerHTML = '<p class="working">Issuing two keys…</p>';
  await frame();
  const sys = ensureSystem();
  const k1 = keygen(sys.msk, parseGates(ELL, 'AND x1 x2'), rng);
  const k2 = keygen(sys.msk, parseGates(ELL, 'AND x3 x4'), rng);
  const x = [1, 0, 1, 0];
  const mu = randomMessage(rng);
  const { ct } = encrypt(sys.msk.pk, x, mu, rng);
  const c1 = evalCt(k1.circuit, x, sys.msk.pk.bs, ct.cs).cs[k1.circuit.output]!;
  const c2 = evalCt(k2.circuit, x, sys.msk.pk.bs, ct.cs).cs[k2.circuit.output]!;
  const swapA = wrongBits(decrypt(sys.msk.pk, k1, ct, { force: true, cF: c2 }).bits!, mu);
  const swapB = wrongBits(decrypt(sys.msk.pk, k2, ct, { force: true, cF: c1 }).bits!, mu);
  const sumTop = { ...k1.top, data: k1.top.data.map((v, i) => v + k2.top.data[i]!) };
  const sumBottom = { ...k1.bottom, data: k1.bottom.data.map((v, i) => v + k2.bottom.data[i]!) };
  const cSum = c1.map((v, j) => (v + c2[j]!) % Q);
  const sum = wrongBits(decrypt(sys.msk.pk, { ...k1, top: sumTop, bottom: sumBottom }, ct, { force: true, cF: cSum }).bits!, mu);
  const swapBlocked = swapA > M / 5 && swapB > M / 5;
  const sumBlocked = sum > M / 5;
  byId('collusion-result').innerHTML =
    `<div class="verdict-row">` +
    verdict('collusion-swap', swapBlocked ? 'ok' : 'fail', swapBlocked ? 'Swap: blocked' : 'Swap: decrypted') +
    verdict('collusion-sum', sumBlocked ? 'ok' : 'fail', sumBlocked ? 'Sum of keys: blocked' : 'Sum of keys: decrypted') +
    `</div><div class="table-scroll" tabindex="0" role="region" aria-label="Collusion attempts"><table><caption>Bits wrong out of ${M}, measured</caption>` +
    `<thead><tr><th scope="col">Attempt</th><th scope="col">Bits wrong</th></tr></thead><tbody>` +
    `<tr><th scope="row">key for AND x1 x2 on c for AND x3 x4</th><td data-field="swap-a">${swapA}</td></tr>` +
    `<tr><th scope="row">key for AND x3 x4 on c for AND x1 x2</th><td data-field="swap-b">${swapB}</td></tr>` +
    `<tr><th scope="row">sum of both keys on the sum of both</th><td data-field="sum">${sum}</td></tr>` +
    `</tbody></table></div>`;
}

/* ------------------------------------------------------------------ */
/* Exhibit 6 — the depth budget                                        */
/* ------------------------------------------------------------------ */

function ladder(variant: 'second' | 'first', depth: number): string {
  const lines = ['XOR x1 x2'];
  const next = ['x3', 'x4', 'x1', 'x2'];
  for (let d = 2; d <= depth; d++) {
    const deep = `g${d - 1}`;
    const fresh = next[d - 2]!;
    lines.push(variant === 'second' ? `XOR ${fresh} ${deep}` : `XOR ${deep} ${fresh}`);
  }
  return lines.join('; ');
}

function renderDepth(): string {
  return section(
    'depth',
    'EXHIBIT 6',
    'The depth budget',
    'A ladder of XOR gates: each layer XORs the previous result with one more attribute, so depth d means d multiplications in a row. ' +
      'For each layer the page issues a real key for the circuit cut at that layer, decrypts a record with x = 0100 (which every prefix ' +
      'authorises), and records the noise against the q/4 margin. In “deep wire second” the noisy wire is the input whose noise R multiplies; ' +
      'in “deep wire first” it is the other one.',
    `<div class="controls">${selectField('dp-variant', 'Ladder', [['second', 'deep wire second (worst case)'], ['first', 'deep wire first']], 'second')}` +
      selectField('dp-depth', 'Depth', [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']], '3') +
      `<button class="btn btn-primary" type="button" id="depth-run">Measure every layer</button></div>`,
  );
}

async function runDepth(): Promise<void> {
  begin('depth');
  const variant = byId<HTMLSelectElement>('dp-variant').value as 'second' | 'first';
  const depth = Number(byId<HTMLSelectElement>('dp-depth').value);
  working('depth', `Issuing ${depth} key(s) and decrypting…`);
  await frame();
  const sys = ensureSystem();
  // x2 = 1 alone: every prefix of the ladder (x1^x2, ^x3, ^x4, ^x1) is 1.
  const x = [0, 1, 0, 0];
  const rows: { layer: number; wire: number; dec: number; wrong: number }[] = [];
  for (let d = 1; d <= depth; d++) {
    const gates = parseGates(ELL, ladder(variant, d));
    const key = keygen(sys.msk, gates, rng);
    const mu = randomMessage(rng);
    const { ct, witness } = encrypt(sys.msk.pk, x, mu, rng);
    const out = decrypt(sys.msk.pk, key, ct);
    if (out.refused) throw new Error(`ladder layer ${d} does not authorise x = ${bitString(x)}`);
    const ev = evalCt(key.circuit, x, sys.msk.pk.bs, ct.cs);
    const pk = evalPk(key.circuit, sys.msk.pk.bs);
    const vals = evalArith(key.circuit, x);
    const w = key.circuit.policyWire as number;
    rows.push({
      layer: d,
      wire: wireNoise(ev.cs[w]!, vals[w]!, pk[w]!, witness.s),
      dec: decryptionNoise(out.v!, mu),
      wrong: wrongBits(out.bits!, mu),
    });
    await frame();
  }
  const crossed = rows.find((r) => r.dec >= QUARTER_Q);
  const last = rows[rows.length - 1]!;
  const scale = Math.max(QUARTER_Q * 1.25, ...rows.map((r) => Math.min(r.dec, QUARTER_Q * 2)));
  const marginAt = (QUARTER_Q / scale) * 100;
  showResult(
    'depth',
    `<div class="verdict-row">` +
      (crossed
        ? verdict('budget-exceeded', 'alarm', `Budget exceeded at layer ${crossed.layer}: noise ${crossed.dec.toLocaleString('en-US')} ≥ q/4 = ${QUARTER_Q.toLocaleString('en-US')}`)
        : verdict('within-budget', 'ok', `Within budget: largest noise ${pct(Math.max(...rows.map((r) => r.dec)))} of q/4`)) +
      `</div>` +
      `<div class="table-scroll" tabindex="0" role="region" aria-label="Noise ledger"><table>` +
      `<caption>Noise ledger: <code>${esc(ladder(variant, depth))}</code>, measured layer by layer</caption>` +
      `<thead><tr><th scope="col">Layer</th><th scope="col">Wire noise ‖e_P‖∞</th><th scope="col">Decryption noise</th><th scope="col">Against q/4</th><th scope="col">Bits wrong</th></tr></thead><tbody>` +
      rows
        .map((r) => {
          const over = r.dec >= QUARTER_Q;
          const width = Math.min(100, (Math.min(r.dec, QUARTER_Q * 2) / scale) * 100);
          return (
            `<tr class="${over ? 'over-row' : ''}" data-layer="${r.layer}"><th scope="row">${r.layer}</th>` +
            `<td data-field="wire-${r.layer}">${r.wire.toLocaleString('en-US')}</td>` +
            `<td data-field="dec-${r.layer}">${r.dec.toLocaleString('en-US')}</td>` +
            `<td><div class="ledger-bar" aria-hidden="true"><div class="ledger-fill${over ? ' over' : ''}" style="width:${width.toFixed(1)}%"></div>` +
            `<div class="ledger-margin" style="left:${marginAt.toFixed(1)}%"></div></div>${over ? ' over' : ` ${pct(r.dec)}`}</td>` +
            `<td data-field="wrong-${r.layer}">${r.wrong}</td></tr>`
          );
        })
        .join('') +
      `</tbody></table></div>` +
      kv([
        ['q/4', QUARTER_Q.toLocaleString('en-US')],
        ['at the last layer', `${last.wrong} of ${M} bits wrong`],
        ['the paper’s requirement', `BGG+14 §1.1 ask for q/B = Ω((p^{k−1}·m)^d) with B the LWE noise bound, p the input bound and k the fan-in. ` +
          `That is an asymptotic bound quoted from the paper; this page does not compute it.`],
      ]) +
      `<p>A measured noise of about half of q (“2× the margin”) means the decryption vector is uniform: every bit is a coin flip. ` +
      `${variant === 'second' ? 'Try the same ladder with the deep wire first.' : 'Compare the worst case, with the deep wire second.'}</p>`,
  );
}

/* ------------------------------------------------------------------ */
/* Exhibits 7, 8 — context and honesty                                 */
/* ------------------------------------------------------------------ */

function renderContext(): string {
  return (
    `<section class="exhibit" id="ex-context" aria-labelledby="context-h"><p class="exhibit-kicker">EXHIBIT 7</p>` +
    `<h2 id="context-h">Two papers, two conventions</h2>` +
    `<p class="lede">Gorbunov, Vaikuntanathan and Wee (STOC 2013) gave the first ABE for all polynomial-size circuits, from LWE. ` +
    `Boneh et al. (EUROCRYPT 2014) gave the key-homomorphic route this lab runs. The rows below are what the papers state, not measurements.</p>` +
    `<div class="table-scroll" tabindex="0" role="region" aria-label="GVW13 and BGG+14 compared"><table><caption>As the papers state them</caption>` +
    `<thead><tr><th scope="col">Aspect</th><th scope="col">GVW13</th><th scope="col">BGG+14</th></tr></thead><tbody>` +
    `<tr><th scope="row">A key decrypts when</th><td>P(x) = 1</td><td>f(x) = 0 (this lab compiles f = 1 − P)</td></tr>` +
    `<tr><th scope="row">Circuits</th><td>Boolean, fan-in 2</td><td>arithmetic: weighted sums and products, large fan-in</td></tr>` +
    `<tr><th scope="row">Secret key size</th><td>O(d²s), s gates or wires (as BGG+14 §1 state it)</td><td>one 2m × m matrix, O(d²) in the depth</td></tr>` +
    `<tr><th scope="row">Mechanism</th><td>two-to-one recoding, per gate</td><td>key-homomorphic Eval_pk / Eval_ct</td></tr>` +
    `</tbody></table></div>` +
    `<p>Neither hides the attributes: Eval_ct needs the values x, which is why BGG+14 note this gives ABE and not predicate encryption. ` +
    `For the attribute-hiding question see <a href="https://systemslibrarian.github.io/crypto-lab-predicate-gate/">Predicate Gate</a>.</p></section>`
  );
}

function renderHonesty(): string {
  return (
    `<section class="exhibit" id="ex-honesty" aria-labelledby="honesty-h"><p class="exhibit-kicker">EXHIBIT 8</p><h2 id="honesty-h">What this is not</h2>` +
    `<div class="honesty-cols"><div><h3>Real here</h3><ul>` +
    `<li>LWE ciphertexts, the gadget matrix and its bit decomposition, Eval_pk and Eval_ct, key generation and decryption, written by hand with exact integer arithmetic.</li>` +
    `<li>MP12 trapdoor generation and a randomised preimage sampler with a perturbation, so two keys for one policy differ.</li>` +
    `<li>Every noise number, bit count, size and time on this page, computed in this tab.</li>` +
    `<li>HKDF-SHA-256 and AES-256-GCM from WebCrypto for the record wrapper, checked against RFC 5869 and Wycheproof vectors.</li>` +
    `</ul></div><div><h3>Not claimed</h3><ul>` +
    `<li><strong>No security level.</strong> n = ${N}, m = ${M}, q = 2^${LOG_Q} are toy parameters chosen so the page is fast and the depth budget is visible. There is no security estimate.</li>` +
    `<li><strong>Toy sampler.</strong> The preimage sampler is randomised, but its Gaussian widths are smaller than MP12’s proof asks for and its perturbation uses floating point, so its output distribution is not the one the proofs need.</li>` +
    `<li><strong>No attribute hiding.</strong> Attributes are public, as in all key-policy ABE.</li>` +
    `<li><strong>No adaptive security.</strong> BGG+14 prove selective security; nothing here re-proves it.</li>` +
    `<li>No constant-time code, no CCA claim; the AES-GCM wrapper is this lab’s adaptation and no theorem covers it.</li>` +
    `<li>Not built: GVW13’s recoding, BGG+14’s key delegation (§5.1), their multilinear-map and garbling results (§6–7), ciphertext-policy lattice ABE, and unbounded depth.</li>` +
    `<li>Design choices of this lab, stated: small integer weights scale directly (BGG+14 use G⁻¹(αG)); constants are a public-key shift; mbar = ${MBAR} instead of about n log q (MP12’s statistical version), for noise headroom.</li>` +
    `</ul></div></div></section>`
  );
}

/* ------------------------------------------------------------------ */
/* Mount                                                               */
/* ------------------------------------------------------------------ */

function mount(): void {
  byId('exhibits').innerHTML =
    `<section class="exhibit" id="intro" aria-labelledby="intro-h"><h2 id="intro-h">A key that carries a program</h2>` +
    `<p>In ordinary encryption a key opens a message or it does not. Here a key carries a whole program as its rule, such as ` +
    `“opens records tagged (x1 and x2) or (x3 and x4)”, and each record is tagged with a few yes-or-no attributes. The maths is ` +
    `the kind post-quantum encryption uses. Every step of the program adds a little noise, so the deeper the program, the more noise, ` +
    `and the system has to be set up in advance for the deepest program it will ever need to run.</p></section>` +
    renderAttributes() +
    renderGate() +
    renderPolicy() +
    renderDecrypt() +
    renderBinding() +
    renderDepth() +
    renderContext() +
    renderHonesty() +
    `<section class="challenge-shell" aria-label="Challenge"><div id="challenge"></div></section>`;

  // A thrown error must not leave a region stuck on "working": report it.
  const guard = (id: string, fn: () => Promise<void>) => (): void => {
    fn().catch((e: unknown) => {
      byId(`${id}-result`).innerHTML = errorNote(`${id}-error`, `Unexpected error: ${e instanceof Error ? e.message : String(e)}`);
      console.error(e);
    });
  };
  byId('attributes-run').addEventListener('click', guard('attributes', runAttributes));
  byId('gate-run').addEventListener('click', guard('gate', runGate));
  byId('policy-run').addEventListener('click', guard('policy', runPolicy));
  byId('policy-second').addEventListener('click', guard('policy', runPolicySecond));
  byId('pol-preset').addEventListener('change', () => {
    const p = PRESETS.find(([v]) => v === byId<HTMLSelectElement>('pol-preset').value)!;
    byId<HTMLTextAreaElement>('pol-gates').value = p[2];
  });
  byId('decrypt-run').addEventListener('click', guard('decrypt', runDecrypt));
  byId('decrypt-force').addEventListener('click', guard('decrypt', runDecryptForce));
  byId('binding-run').addEventListener('click', guard('binding', runBinding));
  byId('collusion-run').addEventListener('click', guard('collusion', runCollusion));
  byId('depth-run').addEventListener('click', guard('depth', runDepth));

  wireRetirement('attributes', 'An attribute', 'Encrypt under these attributes');
  wireRetirement('gate', 'The gate or an input', 'Evaluate both sides');
  wireRetirement('policy', 'The policy', 'Compile and issue a key');
  wireRetirement('decrypt', 'An attribute', 'Encrypt and decrypt');
  wireRetirement('binding', 'Your circuit or the record', 'Try the key on c_g');
  wireRetirement('depth', 'The ladder or the depth', 'Measure every layer');
  retireHooks.policy = () => setKey(null);
  retireHooks.decrypt = () => {
    lastUnauthorised = null;
    byId<HTMLButtonElement>('decrypt-force').disabled = true;
  };

  mountCircuitChallenge(byId('challenge'));
  mountExhibitStrip();
}

mount();
