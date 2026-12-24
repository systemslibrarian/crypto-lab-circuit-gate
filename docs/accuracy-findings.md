# Accuracy findings

What reading the primary sources against the brief and the code turned up, with what was done.
Dated 2026-12-17.

## 1. BGG+14's "SampleRight" is not a mistake; its names are the mirror of ABB10's

The brief said the extracted §4.4 Keygen text ("run algorithm SampleRight(A, T_A, yG + B_f, D, σ)
from Lemma 2.8, part 1") looked wrong, because the operation needed is sampling a preimage for
`(A | B_f)` with the trapdoor of `A`, which Agrawal–Boneh–Boyen call SampleLeft.

Reading BGG+14 Lemma 2.8 (catalog `CL635`): part 1 defines **SampleRight(A, T_A, B, U, σ)** as
exactly that operation, the composition ExtendRight(A, T_A, B) → T_(A|B) and then SampleD; part 2
defines **SampleLeft(A, S, y, U, σ)** as sampling for `(A | yG + AS)` using the trapdoor of G, which
is what the security proof's simulator uses. Agrawal–Boneh–Boyen (EUROCRYPT 2010, §4.1 and §4.2)
use the opposite names: their SampleLeft(A, M1, T_A, u, σ) samples for `F1 = (A | M1)` with the
trapdoor of the left block, and their SampleRight(A, B, R, T_B, u, σ) samples for
`F2 = (A | AR + B)` with the trapdoor of B (checked against the authors' full version).

So BGG+14's Keygen is consistent with its own Lemma 2.8. The code and the page name the operation
the BGG+14 way (SampleRight, Lemma 2.8 part 1), say that ABB10 call the same operation SampleLeft,
and build it the ABB10 way: the bottom block drawn from a discrete Gaussian, then each column of the
top block from MP12 SamplePre.

A smaller point in the same sentence: in the ABE of §4.4 the key is for the public key 0, so the
matrix is `(A | 0·G + B_f) = (A | B_f)`; the `yG +` in the extracted text is carried over from the
FKHE KeyGen with y = 0.

## 2. Weighted sums: this lab scales directly; BGG+14 multiply by G⁻¹(αG)

BGG+14 §4.2 (eq. (6)–(7)) evaluate `α1x1 + … + αkxk` by multiplying each input by
`R_i = G⁻¹(α_i G)`, which works for any `α_i ∈ Z_q` at a noise factor of about m. This lab's
weights are only −2, −1 and 1, so it uses `Σ α_i c_i` and `Σ α_i B_i` directly; the identity
`Σ α_i(x_i G + B_i) = (Σ α_i x_i)G + Σ α_i B_i` is exact, and the noise grows by `Σ|α_i|`. This
is stated in `src/abe/eval.ts`, on the page (Exhibit 2) and in the honesty panel.

## 3. Constants: a public-key shift

BGG+14's gate family has no constant term, and NOT needs one. The lab uses
`(vG + B)ᵀs = ((v + c)G + (B − cG))ᵀs`: the ciphertext piece is unchanged and the public matrix
becomes `B − cG`. Eval_pk / Eval_ct consistency for it is a named test (`src/abe/eval.test.ts`,
"the constant shift is public-key only"), and a mutant that drops the `−cG` is killed by it.

## 4. The noise depends on which input of a product is deep, not only on depth

BGG+14 eq. (10), for k = 2: `c_g = x₂·R₁ᵀc₁ + R₂ᵀc₂` with `R₂ = G⁻¹(−B₁R₁)`. With α = 1 the first
input's noise is multiplied only by the second input's value (0 or 1), while the second input's
noise is multiplied by a matrix of bits with up to nk ones per column. The paper's bounds
(Lemmas 4.4 and 4.5) are worst-case in the depth. Measured here (seeded sweep, `npm run sweep`):
an XOR ladder that keeps the deeper wire as the *second* input fails at depth 3 (94 of 96
decryptions wrong), while the same ladder with the deeper wire *first* decrypts at depth 4 with the
noise below 1% of the margin. The page's depth exhibit shows both, the depth budget is stated for
the worst case, and the Challenge is built on the difference. BGG+14 already note that one input of
a product may be arbitrarily large in Z_q (§1 and §4.2); the measured asymmetry is the noise
counterpart of that remark.

## 5. Parameters were tuned for a visible budget, not derived

`n = 4`, `q = 2^26`, `mbar = 8` (so `m = 112`), LWE error standard deviation 0.5 and sampler
standard deviations 1.5. MP12 take `mbar ≈ n log q` for security; a small `mbar` keeps the
trapdoor short and the keys small, which is what gives depth 2 room. The LWE error of 0.5 is far
below anything secure. All of this is stated as toy, with no security claim. The budget
`D_MAX = 2` is a measurement (worst-case ladder: depth 2 at about 37% of q/4, depth 3 over it) and
is pinned by `src/abe/bgg.test.ts`.

## 6. GVW13 is cited in the version that was read

The catalog row for Gorbunov–Vaikuntanathan–Wee carries the J. ACM 2015 DOI; the saved copy is
ePrint 2013/337 (dated 31 May 2013). Further reading cites the ePrint version and names the STOC
2013 DOI (10.1145/2488608.2488677) and the J. ACM DOI (10.1145/2824233) in its note. The key-size
comparison on the page (O(d²s) for GVW13, O(d²) for BGG+14) is quoted from BGG+14 §1, not from
GVW13 itself, and is labelled that way.

## 7. The Challenge contract differs from the brief's sketch

The brief proposed `build_circuit() -> list[gate]` with an arbitrary target set. The shipped
Challenge uses the shared component's Build entry point, `build_input() -> bytes`, with 3 bytes per
gate, and fixes the target to odd parity over four attributes. Parity was chosen because two
circuits for it compute the same function with different noise (finding 4): the starter fails and
the balanced tree passes.

## 8. The trapdoor text corrected against GPV08 and MP12 (2026-12-24)

- *Gentry, Peikert and Vaikuntanathan* (`CL10320`, §6, §7 and §1.1.2): the page and README said that a sampler
  which always returns the same preimage leaks the trapdoor. GPV08 do return the same key each time for one
  identity. What leaks, in GGH, is the shape of a nearby lattice point found by plain rounding with the secret
  basis. The sentence, its README entry and the Further reading note now say that.
- *The same paper* (§1.1.1 and Theorem 4.1): the sampler hides the shape of the basis only when the Gaussian is
  wide enough, and its width still depends on the length of the Gram-Schmidt vectors. The note now has both
  conditions.
- *Micciancio and Peikert* (`CL9906`, §4.1 and §5.4): the page blamed floating point and small dimensions for the
  sampler's unverified distribution. The Gaussian widths used here are also below what the proofs ask for, as
  `src/lwe/params.ts` already said of the gadget sampler. The page, README and code comments now say so. The
  power-of-two sampler is §4.1, not §4.2, and `mbar` near n log q is the paper's statistical version (§5.2).

No parameter, algorithm, test vector or measured number changed.
