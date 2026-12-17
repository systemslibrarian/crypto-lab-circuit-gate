import {
  renderReadingSection,
  withReadingNotes,
  type ReadingData,
  type StudentExerciseCard,
} from 'crypto-lab-hidden-bit/experiments';

/** Relevant sections were read from the Master Catalog copies before these
 * notes were written. DOI metadata (title, ordered authors, venue, pages,
 * year) was checked against Crossref on 17 December 2026. GVW13 is cited in
 * the ePrint version that was read; its STOC 2013 and J. ACM 2015 DOIs are
 * named in its note. */
export const READING_DATA = {
  papers: {
    bgg14: {
      doi: '10.1007/978-3-642-55220-5_30',
      cite: 'Dan Boneh, Craig Gentry, Sergey Gorbunov, Shai Halevi, Valeria Nikolaenko, Gil Segev, Vinod Vaikuntanathan and Dhinakaran Vinayagamurthy, “Fully Key-Homomorphic Encryption, Arithmetic Circuit ABE and Compact Garbled Circuits,” Lecture Notes in Computer Science, 2014, pp. 533–556',
      short: 'Boneh et al. (2014)',
      library: 'CL635',
      checkedUtc: '2026-12-17',
    },
    gvw13: {
      url: 'https://eprint.iacr.org/2013/337',
      cite: 'Sergey Gorbunov, Vinod Vaikuntanathan and Hoeteck Wee, “Attribute-Based Encryption for Circuits,” IACR Cryptology ePrint Archive, Report 2013/337, 2013',
      short: 'Gorbunov, Vaikuntanathan and Wee (2013)',
      library: 'EP2013-0337',
      checkedUtc: '2026-12-17',
    },
    mp12: {
      doi: '10.1007/978-3-642-29011-4_41',
      cite: 'Daniele Micciancio and Chris Peikert, “Trapdoors for Lattices: Simpler, Tighter, Faster, Smaller,” Lecture Notes in Computer Science, 2012, pp. 700–718',
      short: 'Micciancio and Peikert (2012)',
      library: 'CL9906',
      checkedUtc: '2026-12-17',
    },
    gpv08: {
      doi: '10.1145/1374376.1374407',
      cite: 'Craig Gentry, Chris Peikert and Vinod Vaikuntanathan, “Trapdoors for Hard Lattices and New Cryptographic Constructions,” Proceedings of the 40th Annual ACM Symposium on Theory of Computing, 2008, pp. 197–206',
      short: 'Gentry, Peikert and Vaikuntanathan (2008)',
      library: 'CL10320',
      checkedUtc: '2026-12-17',
    },
    abb10: {
      doi: '10.1007/978-3-642-13190-5_28',
      cite: 'Shweta Agrawal, Dan Boneh and Xavier Boyen, “Efficient Lattice (H)IBE in the Standard Model,” Lecture Notes in Computer Science, 2010, pp. 553–572',
      short: 'Agrawal, Boneh and Boyen (2010)',
      library: 'CL15494',
      checkedUtc: '2026-12-17',
    },
  },
  exhibits: {
    attributes: [
      { paper: 'bgg14', why: 'Section 4.4 gives Enc: the matrix H, the error e built from e0 and the ±1 matrices S_i, and why the S_i are there.' },
    ],
    gate: [
      { paper: 'bgg14', why: 'Section 4.2, equations (5) to (10), give Eval_pk and Eval_ct for weighted sums and products; note which input’s ciphertext is multiplied by R_j.' },
    ],
    policy: [
      { paper: 'bgg14', why: 'Section 4.4’s Keygen samples R_f with (A | B_f) R_f = D; Lemma 2.8 part 1 names that sampler SampleRight.' },
      { paper: 'abb10', why: 'Sections 4.1 and 4.2 define SampleLeft and SampleRight; their SampleLeft uses the trapdoor of the left block, the operation BGG+14 call SampleRight.' },
      { paper: 'mp12', why: 'Sections 4 and 5 give the gadget G, the trapdoor A = [Abar | G − Abar R], and preimage sampling with a perturbation.' },
      { paper: 'gpv08', why: 'The abstract and introduction: the Gaussian sampler’s output distribution is oblivious to the particular basis it was given, the property that stops sampled keys from revealing the trapdoor.' },
    ],
    decrypt: [
      { paper: 'bgg14', why: 'Section 4.4’s Dec outputs ⊥ when f(x) ≠ 0 and otherwise rounds c_out − R_fᵀ(c_in | c_f).' },
    ],
    binding: [
      { paper: 'bgg14', why: 'Section 1.1 explains why a key for the public key 0 alone would be completely insecure, and how binding the key to B_f fixes it.' },
    ],
    depth: [
      { paper: 'bgg14', why: 'Section 1.1 and Lemmas 4.4 and 4.5 give the noise growth per gate and the requirement on q/B as a function of depth.' },
    ],
    context: [
      { paper: 'gvw13', why: 'The first ABE for all polynomial-size circuits; keys decrypt when P(ind) = 1. Published at STOC 2013 (doi:10.1145/2488608.2488677) and in J. ACM in 2015 (doi:10.1145/2824233); this note was written from the ePrint copy.' },
      { paper: 'bgg14', why: 'Section 1 compares key sizes: one 2m × m matrix, O(d²) in the depth, against O(d²s) for earlier circuit ABE.' },
    ],
    honesty: [
      { paper: 'bgg14', why: 'Theorem 4.8 is the selective-security statement this lab does not re-prove.' },
    ],
    challenge: [
      { paper: 'bgg14', why: 'Equation (10)’s product rule is why the order of a gate’s inputs changes the noise, and so whether a parity circuit decrypts.' },
    ],
  },
  labels: {
    attributes: 'Attributes become matrices',
    gate: 'One gate at a time',
    policy: 'Build a policy circuit',
    decrypt: 'Decrypt',
    binding: 'Pick your own circuit, and collude',
    depth: 'The depth budget',
    context: 'Two papers, two conventions',
    honesty: 'What this is not',
    challenge: 'Challenge',
  },
} as const satisfies ReadingData;

export const READING_ORDER = ['attributes', 'gate', 'policy', 'decrypt', 'binding', 'depth', 'context', 'honesty', 'challenge'] as const;

export function withReading(id: string, card: StudentExerciseCard): StudentExerciseCard {
  return withReadingNotes(READING_DATA, id, card);
}

export function readingSectionMarkup(): string {
  return renderReadingSection(READING_DATA, { exhibitOrder: [...READING_ORDER] });
}
