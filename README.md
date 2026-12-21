# Circuit Gate

**Key-policy ABE for circuits · BGG+14 key-homomorphic LWE · toy parameters**

A decryption key carries a whole circuit as its policy. Anyone can re-key a ciphertext gate by gate
to that circuit's matrix; the key decrypts only when the circuit says yes, and the noise each gate
adds sets a depth limit when the system is set up.

## What It Is

An interactive, browser-only lab for **attribute-based encryption for circuits from lattices**.
Pairing-based ABE ([Attribute Gate](https://systemslibrarian.github.io/crypto-lab-attribute-gate/))
handles policies that are formulas. Gorbunov, Vaikuntanathan and Wee (STOC 2013) gave the first ABE
for any polynomial-size circuit, from LWE. This lab runs the simpler route of Boneh, Gentry,
Gorbunov, Halevi, Nikolaenko, Segev, Vaikuntanathan and Vinayagamurthy (EUROCRYPT 2014, "BGG+14"):
**key-homomorphic encryption**.

All of it is written by hand in this repo with exact integer arithmetic:

- **LWE encryption under attribute matrices** (BGG+14 §4.4). A ciphertext for attributes `x` is
  `(Hᵀs + e, Dᵀs + e₁ + ⌈q/2⌉µ)` with `H = (A | x₁G + B₁ | … | x₄G + B₄)` and
  `e = (I | S₁ | … | S₄)ᵀe₀`.
- **The gadget** `G` and its bit decomposition `G⁻¹` (MP12 §4; BGG+14 Lemma 2.4).
- **Eval_pk and Eval_ct** (BGG+14 §4.2–4.3), as two separate functions that are checked against
  each other: a sum adds; a product uses `R = G⁻¹(−B_a)`, giving `B = B_b·R` and
  `c = Rᵀc_b + v_b·c_a`.
- **MP12 gadget trapdoors** (Micciancio–Peikert, EUROCRYPT 2012): `A = [Ā | G − ĀR]`, the
  bit-by-bit gadget sampler for `q = 2^k`, and preimage sampling with a perturbation.
- **Keys**: `R_f ∈ Z^{2m×m}` with `(A | B_f)·R_f = D`, sampled with the trapdoor of `A`. BGG+14's
  Lemma 2.8 part 1 calls this SampleRight; Agrawal–Boneh–Boyen (2010) call the same operation
  SampleLeft (see `docs/accuracy-findings.md`).
- **Decryption**: ⊥ when `f(x) ≠ 0`, before any arithmetic; otherwise round
  `c_out − R_fᵀ(c_in | c_f)`.
- A **record wrapper**: HKDF-SHA-256 turns the decrypted message bits into an AES-256-GCM key. This
  wrapper is the lab's own adaptation; no theorem covers it and there is no CCA claim.

**Conventions.** BGG+14 decrypt when `f(x) = 0`, GVW13 when `P(x) = 1`. The lab takes a Boolean
policy `P` and compiles `f = 1 − P`, so the two agree.

**Security model.** BGG+14 prove selective security under LWE (Theorem 4.8). This lab claims **no
security level**: `n = 4`, `m = 112`, `q = 2^26` and an LWE error of standard deviation 0.5 are toy
values chosen so that the page is fast and the depth budget is visible. The preimage sampler is
randomised, but its floating-point perturbation and toy dimensions mean its output distribution is
not verified to be the one the proofs need. Attributes are public, as in all key-policy ABE.

**Not production cryptography.** A teaching demo. Nothing is constant-time; keys live in memory
for one page session; there is no backend.

## Exhibits

1. **Attributes become matrices** — encrypt under chosen bits; see the shapes of `H` and the
   ciphertext, and a witness check that each piece sits on its own bit's matrix and far from the
   other. Why the `±1` matrices `S_i` are there (the proof's simulator needs them).
2. **One gate at a time** — an addition or a product of two attributes. Eval_pk and Eval_ct are run
   separately and must reach the same matrix; the page measures the noise before and after.
3. **Build a policy circuit** — write `P` with AND, OR, XOR and NOT (or start from a preset). The
   page shows the set of attribute vectors `P` accepts, its depth, `B_f`, and issues a real key,
   checking `(A | B_f)·R_f = D` on screen. A second key for the same policy differs. Policies
   deeper than the budget are allowed and labelled.
4. **Decrypt** — authorised vectors decrypt bit for bit and open the sealed record; unauthorised
   ones get ⊥ before any arithmetic. A second button runs the arithmetic anyway and shows the
   garbage and the GCM refusal.
5. **Pick your own circuit, and collude** — re-key the ciphertext to any circuit `g` the record
   satisfies and try the key for `f` on it (blocked: the key is bound to `B_f`). BGG+14 §1.1's
   "completely insecure" strawman is explained in words, not built. Then two attempts by two
   colluders: swapping keys and summing them. Two attempts, not a proof.
6. **The depth budget** — an XOR ladder measured layer by layer: wire noise and decryption noise
   against the `q/4` margin, with a real key per layer. With the deeper wire as each product's
   second input, the noise passes `q/4` at depth 3. With it first, the same depth stays far under.
7. **Two papers, two conventions** — GVW13 and BGG+14 side by side, as the papers state them.
8. **What this is not** — what is real, what is not claimed, and the lab's design choices.
9. **Challenge** — write `build_input() -> bytes`: a circuit for odd parity of four attributes,
   3 bytes per gate. Every trial runs a fresh setup, issues a real key and decrypts under all 16
   attribute vectors; it wins only if exactly the 8 odd-parity vectors decrypt. The starter
   computes parity correctly and loses on noise; a balanced tree wins.

**Further reading** follows the exhibits: five works mapped to the exhibits they support, DOIs
checked against Crossref on 2026-12-17.

## When to Use It

**Use it to:**

- See how a lattice ciphertext can be re-keyed, gate by gate, to a circuit's matrix.
- Watch noise grow per gate, and why the modulus chosen at setup is a depth budget.
- Find out why two circuits for the same function can differ in whether they decrypt.
- See why the key must be bound to the circuit, and what two colluders try.

**Do NOT use it to:**

- **Protect anything.** Toy parameters with no security level; not production code.
- **Estimate the cost of real lattice ABE.** Real parameters are orders of magnitude larger.
- **Conclude anything about attribute hiding.** Attributes are public here.

## Live Demo

**<https://systemslibrarian.github.io/crypto-lab-circuit-gate/>**

Encrypt under attribute bits, evaluate gates on both sides, write a policy and issue a key, decrypt
and refuse, try to rebind or collude, push the depth past the budget, and build a parity circuit
in Python that still decrypts.

## What Can Go Wrong

- **Too deep a policy.** Each product multiplies noise; past the budget, decryption returns random
  bits (Exhibit 6).
- **The wrong input order.** A product multiplies its second input's noise by a matrix of bits.
  Putting the deeper wire there grows the noise by about a factor of a hundred per layer here
  (Exhibit 6, Challenge).
- **A key not bound to its circuit.** If a key for "value 0" decrypted any re-keyed ciphertext,
  anyone could pick a circuit the record satisfies (BGG+14 §1.1). Binding to `B_f` stops that
  (Exhibit 5).
- **Deterministic trapdoor inversion.** A sampler that always returns the same short preimage leaks
  the trapdoor; the lab's sampler is randomised and two keys for one policy differ (Exhibit 3).
- **Treating toy parameters as safe.** `n = 4` offers no security at all.

## Real-World Usage

Lattice ABE for circuits is a research construction; nothing like it is deployed at scale. Its ideas
(the gadget matrix, key-homomorphism, trapdoor sampling) run through lattice IBE, lattice signatures
such as Falcon's trapdoor sampling, homomorphic encryption and later ABE work. Standardised ABE
(ETSI TS 103 532) is pairing-based and handles formulas, not circuits.

## How to Run Locally

```bash
git clone https://github.com/systemslibrarian/crypto-lab-circuit-gate.git
cd crypto-lab-circuit-gate
npm ci
npm run dev
```

Python kit for the Challenge (standard library only):

```bash
npm run test:python
cd python && python3 run_game.py solutions/tree.py --trials 3
```

## Related Demos

- [Attribute Gate](https://systemslibrarian.github.io/crypto-lab-attribute-gate/) — pairing-based ABE (FAME): policies that are formulas.
- [Predicate Gate](https://systemslibrarian.github.io/crypto-lab-predicate-gate/) — attribute-hiding predicate encryption, the question this lab's Eval_ct cannot answer.
- [Lattice IBE](https://systemslibrarian.github.io/crypto-lab-lattice-ibe/) — GPV trapdoors and dual-Regev identity-based encryption.
- [GGH Trapdoor](https://systemslibrarian.github.io/crypto-lab-ggh-trapdoor/) — why deterministic trapdoor inversion leaks the trapdoor.
- [Function Key](https://systemslibrarian.github.io/crypto-lab-function-key/) — inner-product functional encryption.

## Build & Verify

```bash
npm test                 # Vitest: gadget, trapdoor, circuits, Eval, BGG+14 invariants, Challenge, KATs
npm run test:python      # Python kit + an independent Eval_pk model
npm run build
npm run test:a11y        # axe WCAG A/AA gate, every state driven, desktop and 380px
npm run test:claims      # does the page tell the truth; Challenge; Further reading
npm run test:mutations   # 13 mutants of verdict-owning conditions; each must be killed
npm run sweep            # the seeded noise measurement behind the table below
```

- **No external KATs exist for BGG+14.** The correctness evidence is the equation checks:
  `G·G⁻¹(X) = X`; `A·[R; I] = G`; `A x = u` for sampled preimages; Eval_pk against Eval_ct on every
  wire; `c_w ≈ (v_w G + B_w)ᵀs` in witness mode; `(A | B_f)·R_f = D` for every key; and decryption
  exactly when `f(x) = 0`, over full truth tables.
- **KATs for the primitives the lab composes:** RFC 5869 Appendix A (HKDF-SHA-256) and Wycheproof
  AES-256-GCM vectors (C2SP/wycheproof commit `cb2308fa`), two of them longer than a block.
- **Independent Python model:** `python/tests/test_model.py` rebuilds the public matrices from the
  documented seeded stream and recomputes every truth table and Eval_pk's `B_f` with its own code,
  matching `python/fixtures/eval_pk.json`. The fixtures are self-generated
  (`npm run fixtures:update`), not external vectors.
- **Claims suite (`e2e/claims.spec.ts`):** expected values computed in the test from the page's own
  inputs: shapes, truth sets, gate values, the key equation's first entries against `D`, decryption
  and refusal per attribute vector, binding and collusion, the depth ledger; every fail-closed path,
  retirement, the no-op guard and the negative claims.
- **Mutations (`scripts/mutations.mjs`):** the product's `G⁻¹` input on each side, the `v_b`
  scaling, the constant shift, the `f(x) ≠ 0` early return, the rounding threshold, a deterministic
  sampler, both Challenge win conditions, and four page-level mechanisms. All 13 are killed by their
  named owning tests; the last run is in `mutation-evidence.json`.
- **Accessibility gate:** axe-core WCAG A/AA plus measured text and non-text contrast, control
  names, scroller reachability, focus targets and reflow, at desktop width and 380px.
- **Accuracy notes:** `docs/accuracy-findings.md`, including the SampleLeft/SampleRight naming and
  the measured input-order asymmetry.

### Parameters and the depth budget

`n = 4`, `q = 2^26` (so every product of two entries stays exact in a JavaScript Number),
`k = 26`, `mbar = 8`, `m = mbar + nk = 112`, LWE error standard deviation 0.5, gadget and rounding
standard deviations 1.5, four attributes. A small `mbar` keeps the trapdoor short (largest
singular value about 9) and the keys small (standard deviation about 15), which gives depth 2 room.
BGG+14's requirement is asymptotic, `q/B = Ω((p^{k−1}m)^d)`, and is quoted on the page, not
computed. Measured with `npm run sweep` (6 master keys × 2 keys × the authorised vectors):

| Circuit | Failed decryptions | Largest noise / (q/4) |
|---|---|---|
| ladder, deep wire second, depth 1 | 0 of 96 | 0.004 |
| ladder, deep wire second, depth 2 | 0 of 96 | 0.374 |
| ladder, deep wire second, depth 3 | 94 of 96 | 1.999 |
| ladder, deep wire second, depth 4 | 96 of 96 | 2.000 |
| ladder, deep wire first, depth 3 | 0 of 96 | 0.008 |
| ladder, deep wire first, depth 4 | 0 of 96 | 0.008 |
| balanced XOR tree, depth 2 | 0 of 96 | 0.368 |
| (x1 AND x2) OR (x3 AND x4), depth 2 | 0 of 84 | 0.080 |

A ratio near 2 means the decryption vector is uniform. So the budget is depth 2 in the worst case,
and the noise depends on the circuit's arrangement as well as its depth.

## Performance

Measured in Node 22 on a two-core machine at the shipped parameters (the browser is similar):
setup about 33 ms, KeyGen about 90 ms, Enc about 1.5 ms, Eval_ct about 12 ms and Dec (including
Eval_ct) about 9 ms for `(x1 AND x2) OR (x3 AND x4)`. A key is a 224 × 112 integer matrix whatever
the policy.

---

*One of the browser demos in the [Crypto Lab](https://crypto-lab.systemslibrarian.dev/) suite.*

*"So whether you eat or drink or whatever you do, do it all for the glory of God." — 1 Corinthians 10:31*

The [dated bibliographic verification record](docs/doi-verification.json) identifies the existing reading citations, publication editions and unresolved catalog identities. Bibliographic maintenance does not change scientific-review or Challenge acceptance.
