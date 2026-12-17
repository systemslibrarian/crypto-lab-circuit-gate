"""Standard-library model of Circuit Gate's BGG+14 evaluation and noise.

Written independently of the TypeScript (no shared code). It rebuilds the
public matrices from the documented seeded stream, implements the gadget
decomposition, Eval_pk and Eval_ct, and models decryption noise.

The browser is the implementation: it runs MP12 trapdoor sampling and real
BGG+14 keys. This model has no trapdoor. To estimate decryption it uses the
fact that the decryption noise is e1 - R_top^T e0 - R_bot^T e_f, and draws
R_top and R_bot as discrete Gaussians with the same standard deviation as the
browser's keys. It is a model of the noise, not an encryption scheme.
"""

from __future__ import annotations

import hashlib
import math
import secrets

N = 4
LOG_Q = 26
Q = 1 << LOG_Q
NK = N * LOG_Q
MBAR = 8
M = MBAR + NK
ELL = 4
SIGMA_E = 0.5
KEY_SIGMA = 15.0  # about the browser's measured preimage standard deviation (14 to 15)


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


def parse_bytes(raw: bytes) -> list[tuple[str, int, int | None]]:
    if not isinstance(raw, (bytes, bytearray)):
        raise TypeError("build_input() must return bytes")
    if len(raw) == 0 or len(raw) % 3 or len(raw) > 36:
        raise TypeError("build_input() must return 3 bytes per gate, 1 to 12 gates")
    gates = []
    used: set[int] = set()
    for k in range(0, len(raw), 3):
        op = OPS.get(raw[k])
        if op is None:
            raise TypeError(f"gate {k // 3 + 1}: operation byte {raw[k]} is not 1, 2, 3 or 4")
        a, b = raw[k + 1], raw[k + 2]
        if op == "NOT" and b != 0:
            raise TypeError(f"gate {k // 3 + 1}: NOT takes one input; its third byte must be 0")
        here = ELL + k // 3
        for w in [a] if op == "NOT" else [a, b]:
            if w >= here:
                raise TypeError(f"gate {k // 3 + 1}: a cycle or a forward wire")
            used.add(w)
        gates.append((op, a, None if op == "NOT" else b))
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

def eval_ct(gates, x, bs, cs):
    """Ciphertext of f = 1 - P; needs the public matrices for G^-1(-B_a)."""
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
        bits = bits_of([[(-v) % Q for v in row] for row in mats[a]])
        prod = [(sum(vecs[b][i] for i in range(M) if bits[i][j]) + vals[b] * vecs[a][j]) % Q for j in range(M)]
        p = push(prod, _mul_pk(mats[a], mats[b]), vals[a] * vals[b])
        where.append(p if op == "AND" else push(*lin([(1, a), (1, b), (-1 if op == "OR" else -2, p)])))
    w = push(*lin([(-1, where[-1])]))
    mats[w] = _shift_pk(mats[w], 1)
    vals[w] += 1
    return vecs[w], mats[w]


def centred(v: int) -> int:
    v %= Q
    return v - Q if v > Q // 2 else v


def discrete_gaussian(sigma: float) -> int:
    tail = math.ceil(12 * sigma)
    while True:
        x = secrets.randbelow(2 * tail + 1) - tail
        if secrets.randbelow(1 << 53) / (1 << 53) < math.exp(-(x * x) / (2 * sigma * sigma)):
            return x


def lwe_samples(x, bs, s):
    """Attribute ciphertexts (x_i G + B_i)^T s + S_i^T e0, and c_in's noise e0."""
    e0 = [discrete_gaussian(SIGMA_E) for _ in range(M)]
    cs = []
    for i in range(ELL):
        noise = [sum(e0[k] * (1 if secrets.randbits(1) else -1) for k in range(M)) for _ in range(M)]
        cs.append([(sum((x[i] * gadget_entry(r, j) + bs[i][r][j]) * s[r] for r in range(N)) + noise[j]) % Q for j in range(M)])
    return cs, e0


def model_trial(gates) -> list[tuple[list[int], bool, bool]]:
    """One modelled trial: (x, in the policy, modelled decryption succeeded)."""
    bs = [[[secrets.randbelow(Q) for _ in range(M)] for _ in range(N)] for _ in range(ELL)]
    out = []
    for i in range(16):
        x = [(i >> b) & 1 for b in range(4)]
        if eval_bool(gates, x) != 1:
            out.append((x, False, False))
            continue
        s = [secrets.randbelow(Q) for _ in range(N)]
        cs, e0 = lwe_samples(x, bs, s)
        c_f, b_f = eval_ct(gates, x, bs, cs)
        e_f = [centred(c_f[j] - sum(b_f[r][j] * s[r] for r in range(N))) for j in range(M)]
        e1 = [discrete_gaussian(SIGMA_E) for _ in range(M)]
        ok = True
        for j in range(M):
            top = sum(discrete_gaussian(KEY_SIGMA) * e0[k] for k in range(M))
            bot = sum(discrete_gaussian(KEY_SIGMA) * e_f[k] for k in range(M))
            if abs(e1[j] - top - bot) >= Q // 4:
                ok = False
                break
        out.append((x, True, ok))
    return out
