# Circuit Gate parity-build kit

This kit runs the Circuit Gate Challenge on your own computer, with the same
rules, checks and messages as the Challenge panel on the page.

## The game

Write `def build_input() -> bytes:`. It takes no oracle and returns a policy
circuit, 3 bytes per gate `(op, a, b)`:

- `op` is 1 = AND, 2 = OR, 3 = XOR or 4 = NOT (then `b` is 0);
- `a` and `b` are the input wires. Wires 0..3 are x1..x4, and gate k (from 0)
  writes wire 4 + k;
- a circuit has 1 to 12 gates, and the last gate is the policy P.

Every trial runs a fresh setup, makes one key for your circuit and decrypts a
fresh message under all 16 attribute vectors. You win a trial only if your
circuit accepts exactly the 8 vectors with an odd number of ones **and** all 8
decrypt bit for bit.

- **Exactly the odd-parity vectors decrypt**: a win.
- **Right policy, too much noise**: your circuit computes odd parity, but the
  noise of at least one message reached q/4 = 16777216, so bits flipped.
- **Wrong policy**: your circuit accepts a wrong set of vectors.
- An error ends the whole run, and is never a win or a loss: a value that is
  not bytes, a wrong length, a bad operation byte, a cycle, a gate that nothing
  uses, a Python error, or more than 4 seconds in your program.

## Run it

The kit needs Python 3.10 or newer and nothing else.

```sh
python3 run_game.py starters/build.py
python3 run_game.py solutions/tree.py --trials 20
python3 -m unittest discover -s tests
```

`run_game.py` runs 10 trials unless you give `--trials`, and ends with the
number of wins and a 95% Wilson interval, as the page does. As on the page,
your program runs in a separate Python process. Only its bytes come back.

## How close the kit is to the page

In the browser every trial runs the real scheme: a BGG+14 setup with MP12
trapdoors, a real key for `f = 1 - P`, encryption and decryption. This kit's
`model.py` is an independent standard-library model: it implements the gadget
decomposition, Eval_pk and Eval_ct with its own code, and models decryption
noise by drawing the key's two blocks as discrete Gaussians with the browser's
measured standard deviation. Its results estimate the browser's; they are not
the scheme. In 200 trials of each on 2026-12-24, the worst noise of a trial,
as a part of q/4, had this median (and range):

| Circuit | Page | Kit |
|---|---|---|
| starter | 1.998 (1.980 to 2.000), 0 wins | 1.998 (1.985 to 2.000), 0 wins |
| solution | 0.21 (0.07 to 0.64), 200 wins | 0.22 (0.10 to 0.42), 200 wins |

2 is the largest value that this measure can take.

`tests/test_model.py` checks the browser's pinned fixtures
(`fixtures/eval_pk.json`): it rebuilds B_1..B_4 from the documented seeded
stream (SHA-256 counter blocks, see `model.SeededStream`), recomputes every
truth table and Eval_pk's `B_f`, and compares hashes. `tests/test_kit.py`
checks the game and the runner; `fixtures/decisions.json` holds the results,
refusals and words that the page's tests check too.
