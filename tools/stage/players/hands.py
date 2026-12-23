"""Hands that do what they are there for."""

from gear import *  # noqa: F403


def fretting(B, x, mt, s=1.12, bass=False):
    b = lambda dx, y, z: B @ V((x + dx * s, y, z))
    r = [0.0128 * s, 0.0122 * s, 0.0112 * s, 0.0102 * s]
    w = 0.034
    tips = (0.012, 0.002, -0.008, 0.004) if not bass else (0.004, -0.006, 0.006, -0.01)
    wr = b(-0.012, -0.135, -0.062)
    ops = []
    for i, dx in enumerate((0.038, 0.013, -0.012, -0.037)):
        K = b(dx, -0.054, -0.01)
        ops.append(('+', tube([K, b(dx, -w - 0.016, 0.03), b(dx, -0.02, 0.047), b(dx, tips[i], 0.026)], r), 0.004))
        ops.append(('+', cone(K, wr * 0.62 + K * 0.38, 0.0165 * s, 0.022 * s), 0.016))
    ops += [
        ('+', ell(b(0, -0.085, -0.035), (0.04 * s, 0.034 * s, 0.03 * s)), 0.02),
        ('+', tube([b(0.006, -0.085, -0.05), b(0.018, -0.036, -0.05), b(0.022, 0.008, -0.043)], [0.018 * s, 0.0155 * s, 0.0125 * s]), 0.012),
        ('+', cone(b(-0.004, -0.095, -0.042), wr, 0.028 * s, 0.026 * s), 0.02),
    ]
    clay('handL', ops, mt, 0.0034)
    return wr


def picking(B, mt, s=1.12, bass=False):
    P = V((-0.028, 0.052, 0.056))
    u = V((0.62, -0.78, 0))
    v = V((-0.78, -0.62, 0))
    g = lambda a, c, z: B @ V((P.x + (u.x * a + v.x * c) * s, P.y + (u.y * a + v.y * c) * s, 0.056 + z * s))
    wr = g(-0.088, -0.004, 0.012)
    ops = [('+', box(g(-0.01, 0, 0), (0.03 * s, 0.036 * s, 0.017 * s), 0.014, (B.to_3x3() @ M((u, v, V((0, 0, 1)))).transposed()).to_4x4()))]
    for i, c in enumerate((-0.03, -0.0105, 0.0095, 0.0285)):
        K = g(0.022, c, 0.004)
        out = bass and i < 2
        q = (
            [K, g(0.05, c * 0.95, -0.004), g(0.062, c * 0.9, -0.02), g(0.064, c * 0.85, -0.033)]
            if out
            else [K, g(0.047, c * 0.95, -0.004), g(0.044, c * 0.92, -0.026), g(0.024, c * 0.9, -0.03)]
        )
        ops.append(('+', tube(q, [0.0135 * s, 0.0128 * s, 0.0118 * s, 0.0105 * s]), 0.005))
        ops.append(('+', cone(g(-0.03, c * 0.7, 0), K, 0.018 * s, 0.0155 * s), 0.012))
    ops += [
        (
            '+',
            tube(
                [g(-0.028, -0.03, -0.004), g(0.006, -0.052, -0.008), g(0.044, -0.04, -0.02)]
                if not bass
                else [g(-0.028, -0.03, -0.004), g(0.004, -0.056, -0.012), g(0.034, -0.062, -0.026)],
                [0.0185 * s, 0.0155 * s, 0.0125 * s],
            ),
            0.012,
        ),
        ('+', cone(g(-0.03, 0, 0), wr, 0.028 * s, 0.026 * s), 0.02),
    ]
    clay('handR', ops, mt, 0.0034)
    if not bass:
        me = bpy.data.meshes.new('plec')
        me.from_pydata([g(0.04, -0.05, -0.022), g(0.056, -0.028, -0.022), g(0.066, -0.05, -0.038)], [], [(0, 1, 2)])
        o = bpy.data.objects.new('plec', me)
        here().objects.link(o)
        me.materials.append(toon('plec', GD, '#d97a1c', 0.0))
        m = o.modifiers.new('t', 'SOLIDIFY')
        m.thickness = 0.003
        m.offset = 0
    return wr


def holding(at_, d, w, mt, s=1.12, thumb=1, r=0.021):
    """A fist round a bar along d; w: the way its palm and wrist lie."""
    d = V(d).normalized()
    w = V(w)
    w = (w - d * w.dot(d)).normalized()
    t = d.cross(w) * thumb
    f = lambda a, x, q: at_ + d * x * s + (w * math.cos(a) + t * math.sin(a)) * q
    q = r + 0.0095 * s
    ops = []
    for i, x in enumerate((0.034, 0.0115, -0.0115, -0.034)):
        ops.append(
            (
                '+',
                tube(
                    [f(a, x, q + (0.006 if j == 0 else 0)) for j, a in enumerate((0.35, 1.15, 1.95, 2.75, 3.6, 4.4))],
                    [0.0135 * s, 0.0132 * s, 0.0128 * s, 0.0122 * s, 0.0114 * s, 0.0105 * s],
                ),
                0.004,
            )
        )
    wr = at_ + w * (r + 0.078 * s) - d * 0.018 * s + t * 0.012
    ops += [
        ('+', box(at_ + w * (r + 0.017 * s) + t * 0.006, (0.018 * s, 0.026 * s, 0.042 * s), 0.016, M((w, t, d)).transposed().to_4x4()), 0.012),
        ('+', tube([f(-0.2, 0.018, q + 0.012), f(-1.0, 0.036, q + 0.002), f(-1.9, 0.04, q)], [0.018 * s, 0.015 * s, 0.0125 * s]), 0.012),
        ('+', cone(at_ + w * (r + 0.03 * s), wr, 0.028 * s, 0.026 * s), 0.02),
    ]
    clay('fist', ops, mt, 0.0034)
    return wr


def gesture(h, u, palm, side, mt, kind, s=1.12):
    """An empty hand: u the way the fingers point, palm the way it faces, side +1 where the thumb goes."""
    u = V(u).normalized()
    n = V(palm)
    n = (n - u * n.dot(u)).normalized()
    a = u.cross(n) * side
    b = lambda x, y, z: h + (a * x + n * y + u * z) * s
    ops = [('+', box(b(0, 0, -0.004), (0.038 * s, 0.016 * s, 0.04 * s), 0.015, M((a, n, u)).transposed().to_4x4()))]
    up = {'open': (1, 1, 1, 1), 'horns': (1, 0, 0, 1), 'point': (1, 0, 0, 0), 'two': (1, 1, 0, 0)}[kind]
    for i, x in enumerate((0.0285, 0.0095, -0.0095, -0.0285)):
        L = (0.074, 0.084, 0.078, 0.06)[i]
        q = (
            [b(x, 0, 0.03), b(x * 1.18, 0.003, 0.034 + L * 0.5), b(x * 1.32, 0.012, 0.034 + L)]
            if up[i]
            else [b(x, 0.0, 0.03), b(x, 0.022, 0.05), b(x, 0.038, 0.034), b(x, 0.028, 0.014)]
        )
        ops.append(('+', tube(q, [0.0138 * s, 0.0128 * s, 0.011 * s] if up[i] else [0.0138 * s, 0.0132 * s, 0.0125 * s, 0.0112 * s]), 0.005))
    ops.append(
        (
            '+',
            tube(
                [b(0.028, 0.002, -0.018), b(0.062, 0.01, 0.006), b(0.084, 0.014, 0.034)]
                if kind == 'open'
                else [b(0.028, 0.008, -0.016), b(0.03, 0.042, 0.008), b(0.0, 0.052, 0.026)],
                [0.0185 * s, 0.0155 * s, 0.0125 * s],
            ),
            0.012,
        )
    )
    wr = b(0, -0.002, -0.088)
    ops.append(('+', cone(b(0, 0, -0.03), wr, 0.028 * s, 0.026 * s), 0.02))
    clay('open', ops, mt, 0.0034)
    return wr


def ik(a, b, l1, l2, pole):
    """Where the elbow (or knee) goes between a and b, on the side of `pole`; and b, brought within reach."""
    a, b = V(a), V(b)
    d = b - a
    L = min(d.length, (l1 + l2) * 0.995)
    u = d.normalized()
    b = a + u * L
    x = (l1 * l1 - l2 * l2 + L * L) / (2 * L)
    p = V(pole)
    p = (p - u * p.dot(u)).normalized()
    return a + u * x + p * math.sqrt(max(0, l1 * l1 - x * x)), b
