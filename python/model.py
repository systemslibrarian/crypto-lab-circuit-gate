"""Standard-library model of Circuit Gate's BGG+14 evaluation and noise.

Written independently of the TypeScript (no shared code). It rebuilds the
public matrices from the documented seeded stream, implements the gadget
decomposition, Eval_pk and Eval_ct, and models decryption noise.

The browser is the implementation: it runs MP12 trapdoor sampling and real
BGG+14 keys. This model has no trapdoor. To estimate decryption it uses the
fact that the decryption noise is e1 - R_top^T e0 - R_bot^T e_f, and draws
R_top and R_bot, once per trial, as discrete Gaussians with the same standard
deviation as the browser's keys. It is a model of the noise, not an encryption
scheme.
"""

from __future__ import annotations

import hashlib
import math
import secrets
from bisect import bisect_right
from functools import lru_cache
from itertools import accumulate
from operator import mul

N = 4
LOG_Q = 26
Q = 1 << LOG_Q
NK = N * LOG_Q
MBAR = 8
M = MBAR + NK
ELL = 4
SIGMA_E = 0.5
KEY_SIGMA = 14.5  # the browser's keys: 13.2 to 15.4 over 60 fresh setups, 14.45 on average
MAX_GATES = 12


class SeededStream:
    """block_i = SHA-256(b"crypto-lab-circuit-gate/seeded/" + seed + uint32_be(i))."""

    def __init__(self, seed: str) -> None:
        self._prefix = ("crypto-lab-circuit-gate/seeded/" + seed).encode()
        self._counter = 0
        self._pool = b""

    def take(self, n: int) -> bytes:
        while len(self._pool) < n:
            block = hashlib.sha256(self._prefix + self._counter.to_bytes(4, "big")).digest()
            self._counter += 1
            self._pool += block
        out, self._pool = self._pool[:n], self._pool[n:]
        return out

    def uniform_q(self) -> int:
        return int.from_bytes(self.take(4), "big") & (Q - 1)


def uniform_matrix(stream: SeededStream) -> list[list[int]]:
    return [[stream.uniform_q() for _ in range(M)] for _ in range(N)]


def gadget_entry(row: int, col: int) -> int:
    if col >= NK:
        return 0
    return 1 << (col - row * LOG_Q) if row * LOG_Q <= col < (row + 1) * LOG_Q else 0


def bits_of(matrix: list[list[int]]) -> list[list[int]]:
    """G^-1: an m x m 0/1 matrix, bit i of row r in row r*LOG_Q + i."""
    out = [[0] * M for _ in range(M)]
    for r in range(N):
        for j in range(M):
            v = matrix[r][j] % Q
            for i in range(LOG_Q):
                out[r * LOG_Q + i][j] = (v >> i) & 1
    return out


OPS = {1: "AND", 2: "OR", 3: "XOR", 4: "NOT"}


def parse_text(text: str) -> list[tuple[str, int, int | None]]:
    gates = []
    for line in [p.strip() for p in text.replace(";", "\n").split("\n") if p.strip()]:
        parts = line.split()
        op = parts[0].upper()
        wires = [(int(w[1:]) - 1) if w[0] == "x" else (ELL + int(w[1:]) - 1) for w in parts[1:]]
        gates.append((op, wires[0], wires[1] if len(wires) > 1 else None))
    return gates


def wire_name(w: int) -> str:
    return f"x{w + 1}" if w < ELL else f"g{w - ELL + 1}"


def parse_bytes(raw: bytes) -> list[tuple[str, int, int | None]]:
    """Read (op, a, b) triples, with the page's checks, in the page's order and words."""
    if type(raw) is not bytes:
        raise TypeError("build_input() must return bytes.")
    if len(raw) < 3:
        raise TypeError(f"Wrong length: build_input() needs at least 3 bytes, but you sent {len(raw)}.")
    if len(raw) > 3 * MAX_GATES:
        raise TypeError(f"Wrong length: build_input() may have at most {3 * MAX_GATES} bytes, but you sent {len(raw)}.")
    if len(raw) % 3:
        raise TypeError(f"build_input() must return 3 bytes per gate, 1 to {MAX_GATES} gates (got {len(raw)} bytes).")
    gates = []
    for k in range(0, len(raw), 3):
        number, op, a, b = k // 3 + 1, OPS.get(raw[k]), raw[k + 1], raw[k + 2]
        if op is None:
            raise TypeError(f"gate {number}: operation byte {raw[k]} is not 1 (AND), 2 (OR), 3 (XOR) or 4 (NOT).")
        if op == "NOT" and b != 0:
            raise TypeError(f"gate {number}: NOT takes one input; its third byte must be 0.")
        gates.append((op, a, None if op == "NOT" else b))
    used: set[int] = set()
    for k, (_, a, b) in enumerate(gates):
        here = ELL + k
        for w in (a,) if b is None else (a, b):
            if w == here:
                raise TypeError(f"gate {k + 1} reads its own output: a cycle")
            if w > here:
                raise TypeError(f"gate {k + 1} reads wire {wire_name(w)}, which is not computed yet: a cycle or a forward wire")
            used.add(w)
    for k in range(len(gates) - 1):
        if ELL + k not in used:
            raise TypeError(f"gate {k + 1}'s output is never used: a dangling wire")
    return gates


def eval_bool(gates, x) -> int:
    v = list(x)
    for op, a, b in gates:
        if op == "AND":
            v.append(v[a] & v[b])
        elif op == "OR":
            v.append(v[a] | v[b])
        elif op == "XOR":
            v.append(v[a] ^ v[b])
        else:
            v.append(1 - v[a])
    return v[-1] if gates else 1


def depth(gates) -> int:
    d = [0] * ELL
    for op, a, b in gates:
        d.append(d[a] if op == "NOT" else max(d[a], d[b]) + 1)
    return d[-1] if gates else 0


# --- Eval_pk ------------------------------------------------------------

def _lin(terms):  # terms: list of (coef, matrix)
    return [[sum(c * mat[r][j] for c, mat in terms) % Q for j in range(M)] for r in range(N)]


def _mul_pk(b_a, b_b):
    bits = bits_of([[(-v) % Q for v in row] for row in b_a])
    return [[sum(b_b[r][i] for i in range(M) if bits[i][j]) % Q for j in range(M)] for r in range(N)]


def _shift_pk(b, c):
    return [[(b[r][j] - c * gadget_entry(r, j)) % Q for j in range(M)] for r in range(N)]


def eval_pk(gates, bs):
    """Matrix of f = 1 - P. Boolean gates in arithmetic form:
    NOT a = 1 - a; AND = a b; OR = a + b - a b; XOR = a + b - 2 a b."""
    if not gates:
        return [[0] * M for _ in range(N)]
    w = list(bs)
    for op, a, b in gates:
        if op == "NOT":
            w.append(_shift_pk(_lin([(-1, w[a])]), 1))
            continue
        p = _mul_pk(w[a], w[b])
        if op == "AND":
            w.append(p)
        else:
            w.append(_lin([(1, w[a]), (1, w[b]), (-1 if op == "OR" else -2, p)]))
    return _shift_pk(_lin([(-1, w[-1])]), 1)


# --- Eval_ct, with the noise tracked exactly -----------------------------

def eval_ct(gates, x, bs, cs, public=None):
    """Ciphertext of f = 1 - P; needs the public matrices for G^-1(-B_a).

    public: an empty dict to share between calls with the same gates and bs. It
    keeps each product's bits and matrix, which do not depend on x.
    """
    public = {} if public is None else public
    if not gates:
        return [0] * M, [[0] * M for _ in range(N)]
    vals = list(x)
    mats = list(bs)
    vecs = [list(c) for c in cs]

    def lin(terms):
        return [sum(c * vecs[w][j] for c, w in terms) % Q for j in range(M)], _lin([(c, mats[w]) for c, w in terms]), sum(c * vals[w] for c, w in terms)

    def push(v, b, val):
        vecs.append(v)
        mats.append(b)
        vals.append(val)
        return len(vecs) - 1

    # Boolean wire -> index of the arithmetic entry holding its value: a XOR
    # or OR adds two entries (the product, then the sum), so the indices drift.
    where = list(range(ELL))
    for op, a, b in gates:
        a = where[a]
        if op == "NOT":
            w = push(*lin([(-1, a)]))
            mats[w] = _shift_pk(mats[w], 1)
            vals[w] += 1
            where.append(w)
            continue
        b = where[b]
        if len(vecs) not in public:
            bits = bits_of([[(-v) % Q for v in row] for row in mats[a]])
            public[len(vecs)] = [[i for i in range(M) if bits[i][j]] for j in range(M)], _mul_pk(mats[a], mats[b])
        ones, product = public[len(vecs)]
        prod = [(sum(vecs[b][i] for i in ones[j]) + vals[b] * vecs[a][j]) % Q for j in range(M)]
        p = push(prod, product, vals[a] * vals[b])
        where.append(p if op == "AND" else push(*lin([(1, a), (1, b), (-1 if op == "OR" else -2, p)])))
    w = push(*lin([(-1, where[-1])]))
    mats[w] = _shift_pk(mats[w], 1)
    vals[w] += 1
    return vecs[w], mats[w]


def centred(v: int) -> int:
    v %= Q
    return v - Q if v > Q // 2 else v


@lru_cache(maxsize=None)
def _gaussian_table(sigma: float) -> tuple[int, list[float]]:
    tail = math.ceil(12 * sigma)
    return tail, list(accumulate(math.exp(-(x * x) / (2 * sigma * sigma)) for x in range(-tail, tail + 1)))


def discrete_gaussian(sigma: float) -> int:
    """One integer with weight exp(-x^2 / (2 sigma^2)), cut at 12 sigma, from the system's secure randomness."""
    tail, cumulative = _gaussian_table(sigma)
    u = secrets.randbits(53) / (1 << 53) * cumulative[-1]
    return bisect_right(cumulative, u, 0, 2 * tail) - tail


def lwe_samples(x, bs, s):
    """Attribute ciphertexts (x_i G + B_i)^T s + S_i^T e0, and c_in's noise e0."""
    e0 = [discrete_gaussian(SIGMA_E) for _ in range(M)]
    cs = []
    for i in range(ELL):
        noise = [sum(e0[k] * (1 if secrets.randbits(1) else -1) for k in range(M)) for _ in range(M)]
        cs.append([(sum((x[i] * gadget_entry(r, j) + bs[i][r][j]) * s[r] for r in range(N)) + noise[j]) % Q for j in range(M)])
    return cs, e0


def gaussian_block() -> list[list[int]]:
    return [[discrete_gaussian(KEY_SIGMA) for _ in range(M)] for _ in range(M)]


def model_trial(gates) -> list[tuple[list[int], bool, bool, int | None]]:
    """One modelled trial: (x, in the policy, decrypted bit for bit, largest noise) for all 16 x.

    As on the page, a trial has one setup and one key, and a fresh encryption
    for every x. The noise is None where the policy refuses x.
    """
    bs = [[[secrets.randbelow(Q) for _ in range(M)] for _ in range(N)] for _ in range(ELL)]
    top, bottom = gaussian_block(), gaussian_block()  # row j is column j of R_top, R_bot
    public: dict = {}
    out = []
    for i in range(16):
        x = [(i >> b) & 1 for b in range(4)]
        if eval_bool(gates, x) != 1:
            out.append((x, False, False, None))
            continue
        s = [secrets.randbelow(Q) for _ in range(N)]
        cs, e0 = lwe_samples(x, bs, s)
        c_f, b_f = eval_ct(gates, x, bs, cs, public)
        e_f = [centred(c_f[j] - sum(b_f[r][j] * s[r] for r in range(N))) for j in range(M)]
        decrypted, worst = True, 0
        for j in range(M):
            noise = discrete_gaussian(SIGMA_E) - sum(map(mul, top[j], e0)) - sum(map(mul, bottom[j], e_f))
            mu = secrets.randbits(1)
            bit = 1 if abs(centred(noise + Q // 2 * mu)) >= Q // 4 else 0
            decrypted = decrypted and bit == mu
            worst = max(worst, abs(centred(noise)))
        out.append((x, True, decrypted, worst))
    return out
