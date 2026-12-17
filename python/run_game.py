"""Run a build_input() program against the standard-library model.

    python3 run_game.py starters/build.py --trials 3
    python3 run_game.py solutions/tree.py --trials 3

The browser Challenge runs the real scheme (MP12 keys, BGG+14 decryption).
This runner checks the same format and win rule against model.py's noise
model, so results here are an estimate of what the browser will measure.
"""

from __future__ import annotations

import argparse
import importlib.util
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import model  # noqa: E402


def load(path: str):
    spec = importlib.util.spec_from_file_location("student", path)
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod.build_input


def judge(raw) -> bool:
    gates = model.parse_bytes(raw)
    results = model.model_trial(gates)
    target = lambda x: sum(x) % 2 == 1  # noqa: E731
    return all((decrypted == target(x)) for x, _, decrypted in results)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("program")
    p.add_argument("--trials", type=int, default=3)
    a = p.parse_args()
    build = load(a.program)
    wins = sum(1 for _ in range(a.trials) if judge(build()))
    print(f"successes={wins}/{a.trials} rate={wins / a.trials:.6f}")


if __name__ == "__main__":
    main()
