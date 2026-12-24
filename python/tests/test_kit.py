import contextlib
import io
import json
import math
import pathlib
import random
import secrets
import subprocess
import sys
import tempfile
import types
import unittest
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import model  # noqa: E402
import oracle  # noqa: E402
import run_game  # noqa: E402
from labkit import helpers  # noqa: E402

DECISIONS = json.loads((HERE / "fixtures" / "decisions.json").read_text(encoding="utf-8"))
RESULTS = DECISIONS["results"]
STARTER = (HERE / "starters" / "build.py").read_text(encoding="utf-8")
SOLUTION = (HERE / "solutions" / "tree.py").read_text(encoding="utf-8")
TREE = bytes([3, 0, 1, 3, 2, 3, 3, 4, 5])


def answer_of(source):
    """What a program returns, run in this test's own process."""
    namespace = {"__name__": "__student__"}
    exec(compile(source, "<program>", "exec"), namespace)
    return namespace["build_input"]()


def program(body):
    return "def build_input() -> bytes:\n" + "".join(f"    {line}\n" for line in body.split("\n"))


def rows(accepted=oracle.target, decrypted=oracle.target):
    all_x = [[(i >> b) & 1 for b in range(4)] for i in range(16)]
    return [(x, accepted(x), decrypted(x), 1 if accepted(x) else None) for x in all_x]


class KitTests(unittest.TestCase):
    def test_format_errors(self):
        for raw, msg in [
            (b"", "at least 3 bytes"),  # the page checks the length first, with these words
            (bytes([3, 0, 1, 3]), "3 bytes per gate"),
            (bytes([9, 0, 1]), "operation byte 9"),
            (bytes([4, 0, 1]), "NOT takes one input"),
            (bytes([1, 0, 4]), "cycle"),
            (bytes([1, 0, 1, 1, 2, 3]), "dangling"),
        ]:
            with self.assertRaisesRegex(TypeError, msg):
                model.parse_bytes(raw)
        with self.assertRaisesRegex(TypeError, "must return bytes"):
            model.parse_bytes([3, 0, 1])

    def test_starter_and_solution_compute_odd_parity(self):
        for source in (STARTER, SOLUTION):
            gates = model.parse_bytes(answer_of(source))
            for i in range(16):
                x = [(i >> b) & 1 for b in range(4)]
                self.assertEqual(model.eval_bool(gates, x), sum(x) % 2, source)

    def test_depths(self):
        self.assertEqual(model.depth(model.parse_bytes(answer_of(STARTER))), 3)
        self.assertEqual(model.depth(model.parse_bytes(answer_of(SOLUTION))), 2)

    def test_gaussian_sampler_has_the_stated_spread(self):
        for sigma in (model.SIGMA_E, model.KEY_SIGMA):
            sample = [model.discrete_gaussian(sigma) for _ in range(20_000)]
            self.assertAlmostEqual(sum(sample) / len(sample) / sigma, 0, delta=0.05)
            weight = {x: math.exp(-x * x / (2 * sigma * sigma)) for x in range(-200, 201)}
            spread = sum(x * x * w for x, w in weight.items()) / sum(weight.values())
            self.assertAlmostEqual(sum(v * v for v in sample) / len(sample) / spread, 1, delta=0.1)


class PageAndKitDecideAlike(unittest.TestCase):
    """fixtures/decisions.json is also read by the page's tests."""

    def test_every_circuit_gets_the_pages_result_and_words(self):
        for case in DECISIONS["circuits"]:
            with self.subTest(case["id"]):
                outcome = oracle.create_game().finish(bytes(case["bytes"]))
                words, record = RESULTS[case["result"]], outcome.record
                self.assertEqual(outcome.won, case["result"] == "won")
                self.assertEqual(outcome.title, words["title"])
                self.assertEqual(
                    (record["gates"], record["depth"], record["odd_parity_accepted"], record["even_parity_accepted"]),
                    (len(case["bytes"]) // 3, case["depth"], case["accepted_odd"], case["accepted_even"]),
                )
                self.assertEqual(outcome.detail, words["detail"].format(
                    noise=record["worst_decryption_noise"], decrypted=record["odd_parity_decrypted"], **case,
                ))
                if case["result"] != "wrong_policy":
                    self.assertEqual(record["worst_decryption_noise"] < model.Q // 4, outcome.won)

    def test_a_policy_that_accepts_everyone_loses_though_only_odd_vectors_decrypt(self):
        case = next(c for c in DECISIONS["circuits"] if (c["accepted_odd"], c["accepted_even"]) == (8, 8))
        # A fixed random stream, as in the page's test: with fresh noise, an even vector decrypts by luck in about 1 trial of 100.
        fixed = random.Random(1)
        with mock.patch.object(model, "secrets", types.SimpleNamespace(randbelow=fixed.randrange, randbits=fixed.getrandbits)):
            outcome = oracle.create_game().finish(bytes(case["bytes"]))
        self.assertEqual((outcome.record["odd_parity_decrypted"], outcome.record["even_parity_decrypted"]), (8, 0))
        self.assertFalse(outcome.won)

    def test_every_refusal_has_the_pages_words(self):
        for case in DECISIONS["refused"]:
            with self.assertRaises(oracle.GameError) as caught:
                oracle.create_game().finish(bytes(case["bytes"]))
            self.assertEqual(str(caught.exception), case["message"])
        for value in (*DECISIONS["not_bytes"]["values"], None):
            with self.assertRaises(oracle.GameError) as caught:
                oracle.create_game().finish(value)
            self.assertEqual(str(caught.exception), DECISIONS["not_bytes"]["message"])

    def test_each_win_condition_on_its_own(self):
        self.assertTrue(oracle.wins(rows()))
        self.assertFalse(oracle.wins(rows()[:15]))
        self.assertFalse(oracle.wins(rows(decrypted=lambda x: oracle.target(x) and x != [1, 0, 0, 0])))
        self.assertFalse(oracle.wins(rows(accepted=lambda x: True)))
        self.assertFalse(oracle.wins(rows(accepted=lambda x: oracle.target(x) and x != [1, 0, 0, 0])))
        self.assertFalse(oracle.wins(rows(decrypted=lambda x: True)))

    def test_a_game_takes_one_answer(self):
        game = oracle.create_game()
        game.finish(TREE)
        with self.assertRaisesRegex(oracle.GameError, "This game has ended"):
            game.finish(TREE)

    def test_every_trial_is_fresh_and_uses_the_systems_secure_randomness(self):
        noises = {oracle.create_game().finish(TREE).record["worst_decryption_noise"] for _ in range(4)}
        self.assertEqual(len(noises), 4)
        with mock.patch.object(secrets, "randbelow", wraps=secrets.randbelow) as setup, \
                mock.patch.object(secrets, "randbits", wraps=secrets.randbits) as noise:
            oracle.create_game().finish(TREE)
        self.assertGreaterEqual(setup.call_count, model.ELL * model.N * model.M)
        self.assertGreater(noise.call_count, 2 * model.M * model.M)


class RunnerTests(unittest.TestCase):
    def stopped(self, source, **options):
        with self.assertRaises(run_game.GameStopped) as caught:
            run_game.play(source, **options)
        return str(caught.exception)

    def test_solution_wins_and_starter_loses(self):
        self.assertTrue(run_game.play(SOLUTION).won)
        outcome = run_game.play(STARTER)
        self.assertFalse(outcome.won)
        self.assertEqual(outcome.title, RESULTS["too_much_noise"]["title"])

    def test_program_cannot_reach_or_change_the_checker(self):
        # Each program answers with a circuit that must lose (x1 AND x2), after it tried to change the checker.
        loses = "return bytes([1, 0, 1])"
        everything = "lambda *a, **k: [([(i >> b) & 1 for b in range(4)], bin(i).count('1') % 2 == 1, bin(i).count('1') % 2 == 1, 1) for i in range(16)]"
        for attack in (
            f"import model, oracle\nmodel.model_trial = {everything}\noracle.wins = lambda rows: True\noracle.model.model_trial = model.model_trial",
            "import sys\nmain = sys.modules['__main__']\nmain.Runner.play = lambda *a, **k: None\nmain.wilson = None",
            "import secrets, os\nsecrets.randbelow = lambda n: 0\nsecrets.randbits = lambda n: 0\nos.urandom = bytes",
        ):
            outcome = run_game.play(program(f"{attack}\n{loses}"))
            self.assertEqual((outcome.won, outcome.title), (False, RESULTS["wrong_policy"]["title"]))

    def test_no_game_is_in_the_programs_process(self):
        search = (
            "import gc, sys\n"
            "found = [m for m in ('model', 'oracle') if m in sys.modules]\n"
            "found += [o for o in gc.get_objects() if type(o).__name__ in ('BuildGame', 'Outcome', 'Runner')]\n"
            "return bytes([0]) if found else bytes([3, 0, 1, 3, 2, 3, 3, 4, 5])"
        )
        self.assertTrue(run_game.play(program(search)).won)
        game = oracle.create_game()  # the same search does find a game that is in its own process
        self.assertEqual(answer_of(program(search)), bytes([0]))
        del game

    def test_answers_travel_as_on_the_page(self):
        for expression in ("bytearray(tree)", "memoryview(tree)", "concat(tree[:3], tree[3:])"):
            self.assertTrue(run_game.play(program(f"tree = bytes([3, 0, 1, 3, 2, 3, 3, 4, 5])\nreturn {expression}")).won, expression)
        sneaky = "class Sneaky(bytes):\n    def __getitem__(self, i): return 3\n    def __len__(self): return 9\n" + program("return Sneaky(bytes([1, 0, 1]))")
        self.assertEqual(run_game.play(sneaky).title, RESULTS["wrong_policy"]["title"])
        self.assertTrue(run_game.play("def build_input(oracle):\n    return bytes([3, 0, 1, 3, 2, 3, 3, 4, 5])\n").won)
        for value in ("[3, 0, 1]", "'text'", "7", "True"):
            self.assertEqual(self.stopped(program(f"return {value}")), DECISIONS["not_bytes"]["message"])

    def test_errors_stop_the_run_with_a_reason(self):
        for source, message in (
            (program("return 1 / 0"), "Line 2: ZeroDivisionError: division by zero"),
            ("def build_input(:\n", "Line 1: SyntaxError"),
            (program("pass"), run_game.NOTHING_MESSAGE),
            (program("raise SystemExit"), run_game.EXIT_MESSAGE),
            (program("import os\nos._exit(0)"), run_game.ENDED_MESSAGE),
            (program("return {1, 2}"), "The lab cannot send a value of type set."),
            (program("return oracle.secret()"), run_game.NO_METHODS_MESSAGE),
            ("x = 1\n", run_game.ENTRY_MESSAGE),
        ):
            self.assertIn(message, self.stopped(source))

    def test_time_limit(self):
        self.assertEqual(run_game.TIME_LIMIT, 4.0)
        self.assertIn("took longer than 0.5 seconds", self.stopped(program("import time\ntime.sleep(3)\nreturn bytes(3)"), time_limit=0.5))

    def test_page_helpers_are_in_scope(self):
        source = program("return hex('030001') + blocks(bytes([3, 2, 3]), 3)[0] + xor(bytes([3, 4, 5]), fill(3, 0))")
        self.assertTrue(run_game.play(source).won)
        self.assertEqual(helpers.__all__, ["hex", "xor", "blocks", "concat", "equal", "complement", "fill"])

    def test_run_game_as_a_command(self):
        def run(*arguments):
            return subprocess.run([sys.executable, str(HERE / "run_game.py"), *arguments], cwd=HERE, capture_output=True, text=True, timeout=120)

        done = run("solutions/tree.py", "--trials", "3")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn(f"trial 3: WIN   {RESULTS['won']['title']}. All 8 odd-parity vectors decrypted", done.stdout)
        self.assertIn("circuit-gate-parity-build: 3/3 wins", done.stdout)
        with tempfile.TemporaryDirectory() as folder:
            broken = pathlib.Path(folder) / "broken.py"
            broken.write_text(program("return bytes([1, 0, 4])"), encoding="utf-8")
            failed = run(str(broken), "--trials", "5")
        self.assertEqual(failed.returncode, 1)
        self.assertIn("trial 1: error: gate 1 reads its own output: a cycle", failed.stdout)
        self.assertNotIn("success rate 0", failed.stdout)
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            run_game.main(["solutions/tree.py", "--trials", "0"])


if __name__ == "__main__":
    unittest.main()
