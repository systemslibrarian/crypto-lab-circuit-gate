"""The odd-parity policy game, for your own computer.

build_input() returns a policy circuit, 3 bytes per gate. Every trial runs one
fresh setup, makes one key for your circuit and decrypts a fresh message under
all 16 attribute vectors. You win a trial only if your circuit accepts exactly
the 8 vectors with an odd number of ones and all 8 decrypt bit for bit.

The page runs the real scheme (MP12 keys, BGG+14 encryption and decryption).
This kit uses model.py, a model of the same noise, so its success rates and
noise values are close to the page's but are not the scheme itself. The checks,
titles, details and refusals are the same as on the page.
"""

from dataclasses import dataclass

import model

EXERCISES = ("circuit-gate-parity-build",)
QUARTER_Q = model.Q // 4

WON = "Exactly the odd-parity vectors decrypt"
TOO_MUCH_NOISE = "Right policy, too much noise"
WRONG_POLICY = "Wrong policy"


class GameError(Exception):
    """A broken rule. It ends the game as an error, never as a win."""


@dataclass(frozen=True)
class Outcome:
    won: bool
    title: str
    detail: str
    record: dict


def target(x) -> bool:
    """Odd parity: an odd number of ones."""
    return sum(x) % 2 == 1


def wins(results) -> bool:
    """The win rule for one trial's (x, accepted, decrypted, noise) rows."""
    return len(results) == 16 and all(accepted == target(x) and decrypted == target(x) for x, accepted, decrypted, _ in results)


class BuildGame:
    def __init__(self):
        self._closed = False

    def finish(self, answer) -> Outcome:
        """Check the circuit, run one fresh trial and judge it."""
        if self._closed:
            raise GameError("This game has ended. Start a fresh game.")
        self._closed = True
        try:
            gates = model.parse_bytes(answer)
        except TypeError as error:
            raise GameError(str(error)) from None
        # Your program takes no oracle, so its answer cannot depend on the trial.
        # The setup, the key and the messages are drawn only now, after it answered.
        return judge(gates, model.model_trial(gates))


def judge(gates, results) -> Outcome:
    odd = [row for row in results if target(row[0])]
    even = [row for row in results if not target(row[0])]
    accepted_odd, accepted_even = sum(row[1] for row in odd), sum(row[1] for row in even)
    decrypted_odd, decrypted_even = sum(row[2] for row in odd), sum(row[2] for row in even)
    depth = model.depth(gates)
    worst = max((row[3] for row in results if row[3] is not None), default=0)
    noise = f"Depth {depth}; worst decryption noise {worst}; the limit is q/4 = {QUARTER_Q}."
    record = {
        "gates": len(gates),
        "depth": depth,
        "odd_parity_decrypted": decrypted_odd,
        "even_parity_decrypted": decrypted_even,
        "odd_parity_accepted": accepted_odd,
        "even_parity_accepted": accepted_even,
        "worst_decryption_noise": worst,
    }
    if wins(results):
        return Outcome(True, WON, f"All 8 odd-parity vectors decrypted and the other 8 were refused. {noise}", record)
    if accepted_odd == 8 and accepted_even == 0:
        return Outcome(False, TOO_MUCH_NOISE, f"Your circuit computes odd parity, but only {decrypted_odd} of the 8 odd-parity vectors decrypted. {noise}", record)
    return Outcome(
        False,
        WRONG_POLICY,
        f"Your circuit accepts {accepted_odd} of the 8 odd-parity vectors and {accepted_even} of the 8 even-parity vectors. "
        "It must accept all 8 odd ones and no even ones.",
        record,
    )


def create_game(exercise=EXERCISES[0]) -> BuildGame:
    if exercise not in EXERCISES:
        raise ValueError(f"unknown exercise {exercise!r}; this kit has {', '.join(EXERCISES)}")
    return BuildGame()
