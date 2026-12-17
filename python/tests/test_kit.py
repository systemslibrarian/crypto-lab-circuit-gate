import pathlib
import sys
import unittest

HERE = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import model  # noqa: E402
import run_game  # noqa: E402


class KitTests(unittest.TestCase):
    def test_format_errors(self):
        for raw, msg in [
            (b"", "3 bytes per gate"),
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
        for name in ("starters/build.py", "solutions/tree.py"):
            gates = model.parse_bytes(run_game.load(str(HERE / name))())
            for i in range(16):
                x = [(i >> b) & 1 for b in range(4)]
                self.assertEqual(model.eval_bool(gates, x), sum(x) % 2, name)

    def test_depths(self):
        self.assertEqual(model.depth(model.parse_bytes(run_game.load(str(HERE / "starters/build.py"))())), 3)
        self.assertEqual(model.depth(model.parse_bytes(run_game.load(str(HERE / "solutions/tree.py"))())), 2)


if __name__ == "__main__":
    unittest.main()
