# Circuit Gate parity-build kit

Implement `build_input() -> bytes`: a policy circuit, 3 bytes per gate
`(op, a, b)` with `op` 1 = AND, 2 = OR, 3 = XOR, 4 = NOT (`b` = 0). Wires 0..3
are x1..x4, and gate k (from 0) writes wire 4 + k. The last gate is the
policy P. The goal: exactly the attribute vectors with an odd number of ones
decrypt.

In the browser every trial runs a fresh BGG+14 setup with MP12 trapdoors,
issues a real key for `f = 1 - P`, encrypts a fresh message under all 16
attribute vectors and decrypts each one. This kit's `model.py` is an
independent standard-library model: it implements the gadget decomposition,
Eval_pk and Eval_ct with its own code, and models decryption noise by drawing
the key's two blocks as discrete Gaussians with the browser's measured
standard deviation. Its results estimate the browser's; they are not the
scheme.

```sh
python3 run_game.py starters/build.py --trials 3
python3 run_game.py solutions/tree.py --trials 3
python3 -m unittest discover -s tests
```

`tests/test_model.py` checks the browser's pinned fixtures
(`fixtures/eval_pk.json`): it rebuilds B_1..B_4 from the documented seeded
stream (SHA-256 counter blocks, see `model.SeededStream`), recomputes every
truth table and Eval_pk's `B_f`, and compares hashes.
