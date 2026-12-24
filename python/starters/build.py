def build_input() -> bytes:
    # Each gate is 3 bytes: (op, a, b). op: 1 AND, 2 OR, 3 XOR, 4 NOT (b = 0).
    # Wires 0..3 are x1..x4; gate k (from 0) writes wire 4 + k. The last gate is P.
    # This chain computes odd parity, but its noise is too large to decrypt.
    # TODO: keep the function (odd parity) and change how the gates are arranged.
    return bytes([
        3, 0, 1,   # g1 = XOR x1 x2   (wire 4)
        3, 2, 4,   # g2 = XOR x3 g1   (wire 5)
        3, 3, 5,   # g3 = XOR x4 g2   (wire 6)
    ])
