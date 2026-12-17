def build_input() -> bytes:
    # Odd parity as a balanced tree: depth 2 instead of 3, and no product
    # multiplies a depth-2 wire's noise by G^-1(-B_a).
    return bytes([
        3, 0, 1,   # g1 = XOR x1 x2   (wire 4)
        3, 2, 3,   # g2 = XOR x3 x4   (wire 5)
        3, 4, 5,   # g3 = XOR g1 g2   (wire 6)
    ])
