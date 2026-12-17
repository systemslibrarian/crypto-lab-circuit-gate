"""Independent checks of the browser's pinned fixtures.

Rebuilds B_1..B_4 from the documented seeded stream, recomputes the truth
table and Eval_pk's B_f with model.py's own code, and compares them with
fixtures/eval_pk.json, which the TypeScript wrote.
"""

import hashlib
import json
import pathlib
import sys
import unittest

HERE = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import model  # noqa: E402

FIXTURES = json.loads((HERE / "fixtures" / "eval_pk.json").read_text())


def digest(matrix) -> str:
    return hashlib.sha256(b"".join(v.to_bytes(4, "big") for row in matrix for v in row)).hexdigest()


class FixtureModel(unittest.TestCase):
    def test_parameters_match(self):
        p = FIXTURES["params"]
        self.assertEqual((p["n"], p["m"], p["q"], p["ell"]), (model.N, model.M, model.Q, model.ELL))

    def test_truth_tables(self):
        for c in FIXTURES["circuits"]:
            gates = model.parse_text(c["gates"])
            table = [model.eval_bool(gates, [(i >> b) & 1 for b in range(4)]) for i in range(16)]
            self.assertEqual(table, c["truth_table_x_bit_i_is_index_bit_i"], c["id"])

    def test_eval_pk_matches_the_browser(self):
        for c in FIXTURES["circuits"]:
            stream = model.SeededStream("fixture-" + c["id"])
            bs = [model.uniform_matrix(stream) for _ in range(model.ELL)]
            b_f = model.eval_pk(model.parse_text(c["gates"]), bs)
            self.assertEqual(digest(b_f), c["b_f_sha256"], c["id"])
            self.assertEqual(b_f[0][:8], c["b_f_first"], c["id"])

    def test_key_homomorphism_in_the_model(self):
        """c_f - (f(x) G + B_f)^T s is small, with the model's own LWE samples."""
        stream = model.SeededStream("python-homomorphism")
        bs = [model.uniform_matrix(stream) for _ in range(model.ELL)]
        for src, x in [
            ("AND x1 x2; AND x3 x4; OR g1 g2", [1, 1, 0, 0]),
            ("AND x1 x2; AND x3 x4; OR g1 g2", [0, 1, 0, 1]),
            # XOR and OR each add two arithmetic wires, so later gate indices
            # drift from the Boolean numbering: this case pins the mapping.
            ("XOR x1 x2; XOR x3 x4; XOR g1 g2", [0, 0, 1, 0]),
            ("XOR x1 x2; NOT g1; AND g2 x3; OR g3 x4", [1, 0, 1, 1]),
        ]:
            gates = model.parse_text(src)
            s = [stream.uniform_q() for _ in range(model.N)]
            cs, _ = model.lwe_samples(x, bs, s)
            c_f, b_f = model.eval_ct(gates, x, bs, cs)
            f = 1 - model.eval_bool(gates, x)
            residual = max(
                abs(model.centred(c_f[j] - sum((f * model.gadget_entry(r, j) + b_f[r][j]) * s[r] for r in range(model.N))))
                for j in range(model.M)
            )
            self.assertLess(residual, 1 << 20, src)
            self.assertEqual(b_f, model.eval_pk(gates, bs), src)


if __name__ == "__main__":
    unittest.main()
