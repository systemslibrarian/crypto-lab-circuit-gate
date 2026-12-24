import 'crypto-lab-hidden-bit/experiments/style.css';
import { mountStudentWorkspace, type StudentExercise, type StudentWorkspace } from 'crypto-lab-hidden-bit/experiments';

import starter from '../python/starters/build.py?raw';
import solution from '../python/solutions/tree.py?raw';
import type { BoolGate } from './abe/circuit';
import { MAX_GATES, createParityChallenge } from './challenge/parity-build';

export const PYTHON_STARTER = starter;
export const PYTHON_SOLUTION = solution;

const exercise: StudentExercise<BoolGate[]> = {
  id: 'circuit-gate-parity-build',
  label: 'Build an odd-parity policy that decrypts',
  description: 'Return a policy circuit over x1..x4 that accepts exactly the attribute vectors with an odd number of ones, and whose noise stays low enough to decrypt.',
  inputHint: `Return 3 bytes per gate, (op, a, b): op 1 AND, 2 OR, 3 XOR, 4 NOT (b = 0). Wires 0..3 are x1..x4; gate k writes wire 4 + k. 1 to ${MAX_GATES} gates; the last gate is the policy.`,
  apiHint: 'def build_input() -> bytes returns the serialized circuit. There is no oracle.',
  metric: {
    kind: 'build',
    explanation:
      'Each trial runs a fresh BGG+14 setup, issues a real key for your circuit and decrypts a fresh message under all 16 attribute vectors. A win means that your circuit accepted exactly the 8 odd-parity vectors and that all 8 decrypted, bit for bit.',
  },
  card: {
    construction: 'BGG+14 key-policy ABE at toy parameters (n = 4, m = 112, q = 2^26), MP12 trapdoors, the same code as the live lab.',
    game: 'Write a circuit for odd parity of four attributes. The checker issues a real key for f = 1 − P and decrypts under every attribute vector.',
    budget: 'No oracle calls. One fresh setup, one key and 16 encryptions per trial.',
    predict: 'Exhibit 6 measures two ladders of XOR gates. Which arrangement of three XOR gates do you expect to keep the noise under q/4, and in how many of 10 trials?',
    // The card's reading note and link, as the shared withReadingNotes helper wrote them
    // before the Further reading list moved to src/reading.json (BGG+14 is listed there
    // for the Challenge).
    notes: [
      'Read: Dan Boneh, Craig Gentry, Sergey Gorbunov, Shai Halevi, Valeria Nikolaenko, Gil Segev, Vinod Vaikuntanathan and Dhinakaran Vinayagamurthy, “Fully Key-Homomorphic Encryption, Arithmetic Circuit ABE and Compact Garbled Circuits,” Lecture Notes in Computer Science, 2014, pp. 533–556. Equation (10)’s product rule is why the order of a gate’s inputs changes the noise, and so whether a parity circuit decrypts.',
    ],
    links: [{ href: 'https://doi.org/10.1007/978-3-642-55220-5_30', label: 'Boneh et al. (2014), via its DOI' }],
  },
  starter: 'function build_input() { return new Uint8Array([3, 0, 1, 3, 2, 4, 3, 3, 5]); }',
  python: {
    starter,
    apiHint: 'def build_input() -> bytes returns 3 bytes per gate: (op, a, b). There is no oracle.',
  },
  worked: {
    source: 'function build_input() { return new Uint8Array([3, 0, 1, 3, 2, 3, 3, 4, 5]); }',
    pythonSource: solution,
    title: 'Same function, different noise',
    prediction: 'Every trial: all 8 odd-parity vectors decrypt and the other 8 are refused.',
    explanation:
      'The starter’s chain puts the deeper wire as each XOR’s second input, so every layer multiplies the accumulated noise by G⁻¹(−B_a), and at depth 3 it passes q/4. A balanced tree is depth 2; putting the deeper wire first in the chain also works, because then the noise grows by addition.',
  },
  createGame: () => createParityChallenge(),
};

export function mountCircuitChallenge(panel: HTMLElement): StudentWorkspace {
  panel.classList.add('student-workspace');
  return mountStudentWorkspace(panel, {
    exercises: [exercise],
    kind: 'Build',
    level: 'Advanced',
    heading: 'Challenge',
    kicker: 'STUDENT-WRITTEN PYTHON',
    goal: 'Write an odd-parity policy circuit that accepts exactly the right attribute vectors and still decrypts within the noise budget.',
    intro:
      'A policy is a circuit, and each gate adds noise. The starter computes odd parity correctly and still fails, because of how its gates are arranged. Change the arrangement, not the function.',
    rules:
      'Each trial runs a fresh setup, issues a key for your circuit, encrypts a fresh message under all 16 attribute vectors and decrypts each. You win the trial only if your circuit accepts exactly the 8 odd-parity vectors and all 8 decrypt bit for bit. A circuit with a bad byte, a cycle or an unused gate, a wrong return type, a Python error or a timeout stops the run with an error. It is never counted as a win or a loss.',
    runtimeHint:
      'Your Python runs in an isolated worker and has 4 seconds per trial. Only the bytes you return reach the checker. Setup, keys, encryption and decryption run in the lab’s own JavaScript.',
    traceHint: 'This box shows the result of the last trial: whether your policy was right, its depth and its worst decryption noise. Noise of q/4 or more flips message bits. The exported file adds the counts for each kind of vector. Keys and messages are never shown.',
    languages: ['python'],
    classroom: {
      title: 'A classroom experiment',
      steps: [
        'On paper, check that the starter computes odd parity, and write the depth of every wire next to it.',
        'Run the starter and note its depth and worst noise.',
        'Rearrange the gates without changing the function. Predict the depth and the noise, then measure them.',
        'Find two arrangements that win, and compare their depth and worst noise.',
        'Explain from the product rule c = Rᵀc_b + v_b·c_a why input order changes the noise.',
      ],
      handIn: 'Submit your program, your prediction, the file from Export experiment JSON, and one paragraph on why two circuits for the same function can differ in whether they decrypt.',
    },
    defaultTrials: 10,
    maxTrials: 20,
    pythonKit: { href: 'circuit-gate-python-kit.zip', label: 'Download the Python kit' },
    exportFilename: 'circuit-gate-parity-build.json',
  });
}
