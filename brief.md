# BUILD BRIEF — crypto-lab-circuit-gate

Binding spec: `audits/_MASTER-TEMPLATE.md` in the `crypto-lab` catalog repo. Use the copy in
`../crypto-lab/` if the catalog is cloned beside this repo. Otherwise use a **gitignored** local
copy named `CRYPTO-LAB-TEMPLATE.md` made from the current catalog file (see `audits/kickoff.md`). An
older `CRYPTO-LAB-TEMPLATE.md` from August 2026 still describes a theme toggle and the old deploy
file; it is not the standard. Start the build with `audits/kickoff.md`, which is the whole prompt.
Where this brief and the template disagree on structure, the template wins; report the conflict.
Where this brief is stricter on substance, the brief wins.

Written 2026-12-17. This brief fills the template's NEW DEMO BRIEF block and the seven §1 sections,
then turns them into acceptance checks.

---

## NEW DEMO BRIEF

| Field | Value |
|---|---|
| **Repo name** | `crypto-lab-circuit-gate` |
| **Short name (H1)** | Circuit Gate |
| **Subtitle (spec label)** | Key-policy ABE for circuits · BGG+14 key-homomorphic LWE · toy parameters |
| **One-liner** | A decryption key carries a whole circuit as its policy: the ciphertext is re-keyed gate by gate to that circuit's matrix, and the noise this adds sets a depth limit at setup. |
| **Concept to teach** | Lattice ABE replaces pairings with key-homomorphism. Anyone can transform a ciphertext under the attribute matrices into one under the matrix of any circuit `f`; a key for `f` is a short trapdoor preimage for that matrix, and decryption works only when `f(x) = 0`. Each gate multiplies the noise, so the modulus chosen at setup is a depth budget. |
| **Primitives / spec** | Boneh, Gentry, Gorbunov, Halevi, Nikolaenko, Segev, Vaikuntanathan, Vinayagamurthy, "Fully Key-Homomorphic Encryption, Arithmetic Circuit ABE, and Compact Garbled Circuits" (EUROCRYPT 2014), §4.2–4.4; Micciancio–Peikert gadget trapdoors (EUROCRYPT 2012) for TrapGen and preimage sampling. Gorbunov–Vaikuntanathan–Wee (STOC 2013) is cited as the first ABE for circuits, not implemented. AES-256-GCM via WebCrypto for the record wrapper. |
| **`--accent`** | `#f472b6` (the lab's identity colour; it differs from Lattice IBE `#62e6b4`, Attribute Gate `#38bdf8` and the new Predicate Gate `#c084fc`). Verify contrast on the surfaces it sits on. The **card** accent comes from the catalog grid's rotation and is chosen by the catalog session. |
| **Favicon** | 🔌 — grep the sibling labs' favicons first; if taken, report it and propose another. |
| **In scope** | BGG+14 Setup / KeyGen / Enc / Dec for Boolean circuits encoded arithmetically (`x_i ∈ {0, 1}`); `Eval_pk` and `Eval_ct` for weighted addition and multiplication gates; gadget matrix `G` and its decomposition `G⁻¹`; MP12 trapdoor generation and randomised preimage sampling; a measured noise ledger per gate and per depth; a depth-budget failure; a binding demonstration; two collusion attempts; a Python Challenge. |
| **Non-goals** | GVW13's two-to-one recoding; secure parameters or any security estimate; adaptive security; unbounded-depth ABE; attribute hiding; ciphertext-policy lattice ABE; key delegation (BGG §5.1); BGG §6 (multilinear maps) and §7 (garbled circuits / single-key FE). |

---

## Thesis

Pairing ABE (Attribute Gate) handles policies that are formulas (monotone span programs). GVW13 was
the first ABE for **any** polynomial-size circuit, from LWE (the property the NTT Research
timeline highlights as post-quantum). BGG+14 gives a simpler way to the same goal, and that is the
one to build:

- **Encrypt** to the attribute vector `x` with dual-Regev encryption under
  `H = (A | x₁G + B₁ | … | x_ℓG + B_ℓ)` (BGG §1.1 and §4.4).
- **Key-homomorphism.** From public matrices only, `Eval_pk(f, B₁…B_ℓ) = B_f`. From the
  ciphertext and the (public) attributes, `Eval_ct(f, {(x_i, B_i, c_i)}) = c_f ≈ (f(x)·G + B_f)ᵀs`.
  Addition adds; multiplication uses the gadget decomposition (BGG §1.1: compute `R` with
  `GR = −B₁`, then `Rᵀc_y + y·c_x`). That **needs `y`**, which is why this is ABE and not predicate
  encryption, as BGG §1.1 notes.
- **A key for `f`** is a short `R_f ∈ Z^{2m×m}` with `(A | B_f)·R_f = D`, sampled with the master
  trapdoor for `A`. It decrypts exactly when `f(x) = 0`, and its size does not depend on the
  circuit (BGG §4.4).
- **Noise.** BGG §1.1: a k-way addition multiplies the noise by `O(km)`; a k-way multiplication with
  inputs in `[−p, p]` by `O(p^{k−1}m)`; depth `d` gives `O((p^{k−1}m)^d)`. So `q` must exceed that,
  and **the modulus fixed at setup is a depth limit**. This is the headline mechanism. The page
  shows it gate by gate, from **measured** noise.

**Convention.** BGG decrypts when `f(x) = 0`; GVW13 decrypts when `P(ind) = 1`. For a Boolean
policy `P`, the lab compiles `f = 1 − P`. Show both conventions side by side so a reader moving
between the papers is not misled.

---

## The construction (read from the PDF, not from this summary)

Catalog `CL635`, §4.4 (Setup, Keygen, Enc, Dec) and §4.2–4.3 (gate and circuit evaluation). As
extracted:

- **Setup:** `(A, T_A) ← TrapGen(1ⁿ, 1ᵐ, q)`; random `D, B₁, …, B_ℓ ∈ Z_q^{n×m}`;
  `mpk = (A, D, B₁…B_ℓ)`, `msk = (T_A, D, B₁…B_ℓ)`.
- **Keygen(msk, f):** `B_f = Eval_pk(f, B)`; sample low-norm `R_f ∈ Z^{2m×m}` from the discrete
  Gaussian on `Λ_q^D(A | B_f)` so that `(A | B_f)·R_f = D`.
- **Enc(mpk, x, µ ∈ {0,1}ᵐ):** `s ← Z_qⁿ`; `e₀, e₁ ← χᵐ`; `S_i ← {±1}^{m×m}`;
  `e = (I_m | S₁ | … | S_ℓ)ᵀ e₀`; `c = (Hᵀs + e, Dᵀs + e₁ + ⌈q/2⌉µ)`.
- **Dec:** if `f(x) ≠ 0`, output ⊥. Otherwise `c_f = Eval_ct(f, …)`,
  `c'_f = (c_in | c_f)`, output `Round(c_out − R_fᵀ c'_f)`.

**A correction to watch for.** The extracted §4.4 text says Keygen runs
"SampleRight(A, T_A, yG + B_f, D, σ) from Lemma 2.8, part 1". The operation actually needed is
sampling a preimage for `(A | B_f)` **using the trapdoor of `A`**, which is what Agrawal–Boneh–Boyen
call SampleLeft. Read Lemma 2.8 in the PDF, name in the code and on the page the algorithm the
paper's lemma actually describes, and record the reading in `docs/accuracy-findings.md`. Do not
copy the name from this brief.

**Why the `S_i` matrices in Enc.** They are what lets the security proof's simulator (`Eval_sim`)
answer key queries. Keep them, even though correctness alone would not need them, and say so on the
page.

**Constants and NOT.** BGG §4.2's gate family is weighted sums `α₁x₁ + … + α_kx_k` and products
`α·x₁⋯x_k`, with no constant term. A Boolean NOT or NAND needs a constant. Either add a public
attribute fixed to 1, or shift the public matrix: since `(xG + B)ᵀs = ((x + c)G + (B − cG))ᵀs`,
adding a constant `c` is done on the public-key side alone. Derive whichever you use in a comment,
and prove `Eval_pk` / `Eval_ct` consistency for it in a test (invariant 3).

**Dimensions.** Follow BGG: `A, B_i, D, G ∈ Z_q^{n×m}`, with the gadget padded to `m` columns where
needed. MP12's `A = [Ā | HG − ĀR]` form gives the trapdoor; read MP12 §5 (catalog `CL9906`) for
TrapGen and for preimage sampling with a perturbation. A short-basis GPV sampler, in the style of
Lattice IBE's `SampleD`, is acceptable instead. **Whichever is used, the sampler is randomised;
deterministic trapdoor inversion is forbidden**, because it leaks the trapdoor (the lesson the GGH
Trapdoor lab teaches). Two keys for the same `f` must differ, both must satisfy
`(A | B_f)R_f = D`, and the page labels the sampler's distribution as unverified at toy size.

**Parameters.** Choose `n`, `q`, `m`, `χ` and `σ` so that the page runs quickly, decryption is
reliable up to a stated depth `d_max`, and the measured noise at depth `d_max + 1` reliably
exceeds the decryption margin `q/4`. Write the choice and the reasoning in the README. **Claim no
security level.** Show BGG's asymptotic requirement `q = Ω(B·(p^{k−1}m)^d)` beside the measured
numbers, labelled as the paper's bound, not as a computation of this lab. Use exact integer
arithmetic (BigInt, or Numbers with a proven bound); a test asserts no intermediate exceeds the
safe range if Numbers are used.

---

## §1 SCOPE

**Real:** LWE ciphertexts, gadget decomposition, MP12 (or GPV) trapdoor sampling, `Eval_pk` and
`Eval_ct`, decryption, all hand-written in `src/lwe/` and `src/abe/`; AES-256-GCM via WebCrypto
for the optional record wrapper; randomness from `crypto.getRandomValues` (a seeded mode is
allowed for fixtures and must be labelled).

**Modeled:** the authority and the user are panels on one page.

**Not implemented** (honesty panel, one line each): everything in Non-goals; a concrete security
estimate; constant-time code; CCA.

---

## §1 SECURITY / CORRECTNESS INVARIANTS

Each is a named test with expectations written from the paper's equations, and each rendered
verdict gets a §4.1c mutation of the mechanism behind it.

1. **Gadget identity.** `G · G⁻¹(M) = M mod q` for random `M`, and every entry of `G⁻¹(M)` is in
   `{0, 1}`.
2. **Trapdoor keys solve their equation.** `(A | B_f)·R_f = D mod q` for every key; two keys for the
   same `f` differ; every entry of `R_f` is within the stated bound.
3. **Key-homomorphism, independently checked.** For every gate type and for fixture circuits,
   `c_f − (f(x)G + B_f)ᵀs` is small (witness mode: the lab knows `s`). Its measured infinity norm
   is shown and stays under the margin up to `d_max`. `B_f` from `Eval_pk` and the matrix implied by
   `Eval_ct` are computed by **separate** code paths and compared.
4. **Authorised decrypts, unauthorised does not.** With `f(x) = 0`, `µ` is recovered bit for bit.
   With `f(x) ≠ 0`, Dec returns ⊥ **before** any arithmetic (as §4.4 specifies). Separately, a forced
   run of the arithmetic shows wrong bits, and the AES-GCM wrapper refuses.
5. **The key is bound to its circuit.** A key for `f` applied to `c_g` for a different circuit `g`
   with `g(x) = 0` (the attacker picks `g`) fails. The page shows `B_g ≠ B_f` and the resulting
   garbage. BGG §1.1's "completely insecure" strawman (a key not bound to the circuit encoding) is
   explained in words with the citation; **do not implement a fake version of it.**
6. **Two collusion attempts fail.** Keys `R_{f₁}`, `R_{f₂}` with `f₁(x) ≠ 0` and `f₂(x) ≠ 0`:
   applying either to the other's re-keyed ciphertext, and using their sum, both fail. The page
   says these are two attempts, not a proof.
7. **Depth budget.** With the fixed parameters, every fixture circuit of depth `≤ d_max` decrypts;
   at `d_max + 1` the measured noise exceeds `q/4` and decryption errs. Seeded, so the test is
   deterministic.
8. **Key size is constant.** `R_f` has the same dimensions for circuits of different size and
   depth (measured), matching BGG §4.4's statement. GVW13's `O(d²s)` key size and BGG's `O(d²)`
   comparison are shown as the paper's claims, labelled as such.
9. **Convention.** For a Boolean `P`, the compiled `f = 1 − P` satisfies `f(x) = 0` iff `P(x) = 1`,
   over the full truth table of each fixture.
10. **Retirement and no-op guard** (§4.1b) for every verdict.

---

## §1 ARCHITECTURE

```
src/lwe/params.ts     n, q, m, chi, sigma; bounds; exactness guard
src/lwe/gadget.ts     G, G⁻¹
src/lwe/trapdoor.ts   MP12 TrapGen, randomised preimage sampling (or GPV SampleD)
src/abe/circuit.ts    gate list, Boolean→arithmetic compiler, depth, f = 1 − P
src/abe/eval.ts       Eval_pk and Eval_ct (separate functions, no shared helpers for the core step)
src/abe/bgg.ts        setup / keygen / encrypt / decrypt (+ witness)
src/abe/noise.ts      measured norms per gate and per layer
src/record.ts         optional AES-256-GCM wrapper for a key carried in µ
src/ui/*.ts
src/**/*.test.ts
python/               Challenge kit + an independent pure-Python model of Eval_pk/Eval_ct
```

The Python model must recompute `B_f` and the noise bound on the pinned fixtures without sharing
code with the TypeScript.

---

## §1 UI

1. **Plain-language intro** (no maths): a key that carries a whole program as its rule, built from
   the kind of maths post-quantum encryption uses, at a price that grows with how deep the program
   is.
2. **Attributes become matrices.** Choose bits `x`; see `H` and the ciphertext pieces (shapes, a
   few entries; no wall of numbers).
3. **One gate at a time.** Add or multiply two attributes; see `Eval_pk` on the public side and
   `Eval_ct` on the ciphertext side agree (invariant 3), with the noise before and after.
4. **Build a policy circuit.** A small gate editor (AND, OR, NOT, XOR compiled to arithmetic). Show
   `f = 1 − P`, the circuit's depth and `B_f`. Then issue a key and check `(A | B_f)R_f = D` on
   screen.
5. **Decrypt.** Authorised and unauthorised attribute vectors, using the real run.
6. **Pick your own circuit** (binding, invariant 5) and **two colluders** (invariant 6).
7. **Depth budget.** A per-layer noise ledger against the `q/4` line. Add one more layer and watch
   it fail.
8. **Context.** GVW13 versus BGG+14 (conventions, key sizes as the papers state them), and a link
   to Predicate Gate for the attribute-hiding question that BGG's multiplication cannot answer.
9. **What this is not** (honesty panel).
10. **Challenge** (last), then **Further reading**.

Stacks below 640 px.

---

## §1 VISUAL SEMANTICS

- Authorised decryption: success. Unauthorised refusal: correct refusal, not an error.
- Depth-budget failure: a **budget exceeded** state, showing the measured noise number, the `q/4`
  margin and the layer where it was crossed.
- Binding and collusion failures: blocked (the system is working).
- The noise ledger is a discrete per-gate table or bar list of measured integers, not a smooth
  curve.
- Icon + text + colour throughout; check in grayscale and deuteranopia.

---

## §1 EDGE CASES (fail closed, each with a tooltip)

- An attribute outside `{0, 1}` in Boolean mode: reject (the multiplication noise bound assumes
  `p = 1`).
- A circuit with a cycle or a dangling wire: reject at compile time.
- A circuit deeper than the parameter set supports: allow it, label it "beyond the budget", and
  show the measured failure. Do not silently refuse; the failure is the lesson.
- An empty circuit, or a constant-0 / constant-1 policy: allowed, labelled ("everyone" / "no one").
- `ℓ` larger than the public key's attribute count: refuse.
- Any input change retires dependent verdicts, and says so.

---

## §1 EXTENSION SEAMS (`// [extension] point`, do not build)

- GVW13's two-to-one recoding, side by side.
- BGG §5.1 key delegation.
- A modulus-raising or bootstrapping story for unbounded depth (catalog has later work, e.g.
  `CL8783`).

---

## §2 TEACH

- The headline mechanism is the noise ledger: show it gate by gate.
- Break it yourself: exceed the depth budget; pick your own circuit; collude.
- Compute both sides and compare: `Eval_pk` versus `Eval_ct`; `(A | B_f)R_f` versus `D`.
- Visual honesty: lattices here are over `Z_q`; do not draw real-plane lattice pictures as if they
  were the object.
- **Copyright:** ideas are not copyrighted. Recreate any figure from the papers' concepts and the
  lab's own computed data in the lab's own design; never trace a figure, its layout, labels or
  styling. Quote at most one short passage from any one article and paraphrase the rest.

---

## §2.1 CHALLENGE

- **Kind:** Build. **Goal:** write `build_circuit() -> list[gate]` that authorises exactly the
  attribute vectors in a given target set, within the depth budget.
- **Checker:** the authoritative JavaScript oracle compiles the student's circuit, issues a real
  key, encrypts a fresh random `µ` under **every** `x` in `{0,1}^ℓ` (small `ℓ`), and accepts only
  if exactly the target set decrypts. Fresh setup per trial. Report depth used and measured noise.
- **Tier:** B (benign construction). Mutate the oracle's win/lose check.
- Shared component from `crypto-lab-hidden-bit` at an exact pinned release; Python only; deferred
  Pyodide load; kit with starter, solution, fixtures and native tests; share links carry source
  only.

---

## §2.2 FURTHER READING

Verify every DOI's title, authors, venue, pages and year against Crossref (DataCite on a 404),
record the check date, and read the cited sections first. **The saved GVW13 copy is ePrint 2013/337;
the catalog row's DOI is the 2015 JACM version.** Cite the version you read, and distinguish them.

| Exhibit(s) | Work | Catalog ID | Identifier (verify) |
|---|---|---|---|
| 2–7 | Boneh et al., "Fully Key-Homomorphic Encryption, Arithmetic Circuit ABE, and Compact Garbled Circuits", EUROCRYPT 2014 | `CL635` | `10.1007/978-3-642-55220-5_30` |
| 1, 8 | Gorbunov, Vaikuntanathan, Wee, "Attribute-Based Encryption for Circuits" | `EP2013-0337` | STOC 2013: `10.1145/2488608.2488677`; J. ACM 2015: `10.1145/2824233` |
| 4 | Micciancio, Peikert, "Trapdoors for Lattices: Simpler, Tighter, Faster, Smaller", EUROCRYPT 2012 | `CL9906` | `10.1007/978-3-642-29011-4_41` |
| 4 | Gentry, Peikert, Vaikuntanathan, "Trapdoors for Hard Lattices and New Cryptographic Constructions", STOC 2008 | `CL10320` | `10.1145/1374376.1374407` |
| 2, 4 | Agrawal, Boneh, Boyen, "Efficient Lattice (H)IBE in the Standard Model", EUROCRYPT 2010 | `CL15494` | `10.1007/978-3-642-13190-5_28` |
| 8 | Agrawal, Freeman, Vaikuntanathan, "Functional Encryption for Inner Product Predicates from Learning with Errors", ASIACRYPT 2011 | `EP2011-0410` | `10.1007/978-3-642-25385-0_2` |

Drop any row the build does not actually teach from.

---

## ACCEPTANCE CHECKS

1. Vitest: every invariant is a named test with expectations written from the equations; the
   Python model agrees on pinned fixtures.
2. No external KATs exist for BGG+14. The gadget, trapdoor and Eval checks above are the
   correctness evidence; say so in the README. Seeded transcripts are pinned only after the Python
   model agrees, and are labelled self-generated.
3. `e2e/claims.spec.ts`: headline recomputed from on-screen values (parse `D`, `B_f`, `R_f` shapes
   and a spot check of `(A | B_f)R_f = D`); every fail-closed path; the depth-budget failure;
   retirement; no-op guard; §4.1d negative claims (no security estimate; no attribute hiding; toy
   sampler; no adaptive security).
4. Mutations (from a script, §4.1c): the multiplication gate's `G⁻¹` input, the `y` scaling, the
   NOT/constant shift, the `f(x) ≠ 0` early return, the rounding threshold, the sampler's
   randomness (make it deterministic: invariant 2's "two keys differ" must fail), and the Challenge
   win check.
5. a11y: zero violations with every section driven into its post-interaction, failure and
   budget-exceeded states.
6. README per §5; LICENSE (MIT, Paul Clark); root `.gitignore`; deploy and Dependabot per §6–§6.2.
   **Performance** section with measured KeyGen / Enc / Eval / Dec times at the shipped parameters.

## Hand-off

When built, report so the `crypto-lab` hub session adds the card (proposed category
`ENCRYPTION | POST-QUANTUM`, like Lattice IBE), the section mapping, `concept-coverage.md` (§47)
and the corpus entry. Do not edit catalog files from this repo.

---

*"So whether you eat or drink or whatever you do, do it all for the glory of God." — 1 Corinthians 10:31*
