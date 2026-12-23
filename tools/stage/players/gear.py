"""Comic instruments: bold outlines, few big parts, flat colours. Neck frame: X up the neck, Y toward the player's head, Z out."""

from kit import *  # noqa: F403

CR = '#dcd8ee'
DK = '#221c30'
IV = '#fff6e3'
GD = '#ffc93c'
WD = '#e0a565'
RW = '#4a2b33'
Lc = lambda h: lin(h)


def shapes(kind):
    r = instruments.rounded
    if kind == 'vee':
        return r(
            [
                (0.17, 0.036),
                (0.05, 0.085),
                (-0.3, 0.215),
                (-0.335, 0.17),
                (-0.13, 0.02),
                (-0.13, -0.02),
                (-0.335, -0.17),
                (-0.3, -0.215),
                (0.05, -0.085),
                (0.17, -0.036),
            ],
            3,
        )
    if kind == 'bolt':
        return r(
            [
                (0.16, 0.04),
                (0.235, 0.15),
                (0.2, 0.18),
                (0.03, 0.105),
                (-0.22, 0.215),
                (-0.275, 0.2),
                (-0.2, 0.03),
                (-0.315, -0.09),
                (-0.29, -0.135),
                (-0.06, -0.125),
                (0.12, -0.2),
                (0.16, -0.175),
                (0.115, -0.045),
            ],
            3,
        )
    if kind == 'round':
        o = [
            (0.15, 0.04),
            (0.155, 0.09),
            (0.11, 0.125),
            (0.04, 0.12),
            (-0.02, 0.105),
            (-0.09, 0.135),
            (-0.17, 0.16),
            (-0.25, 0.13),
            (-0.285, 0.05),
            (-0.285, -0.05),
            (-0.25, -0.13),
            (-0.17, -0.16),
            (-0.09, -0.14),
            (-0.01, -0.11),
            (0.04, -0.115),
            (0.085, -0.135),
            (0.12, -0.12),
            (0.1, -0.075),
            (0.085, -0.04),
        ]
        return r(o, 4)
    if kind == 'block':
        return r(
            [
                (0.13, 0.035),
                (0.24, 0.12),
                (0.215, 0.155),
                (0.1, 0.13),
                (-0.02, 0.115),
                (-0.16, 0.155),
                (-0.29, 0.14),
                (-0.32, 0.06),
                (-0.3, -0.08),
                (-0.27, -0.15),
                (-0.12, -0.15),
                (0, -0.115),
                (0.12, -0.155),
                (0.175, -0.135),
                (0.13, -0.06),
            ],
            3,
        )
    if kind == 'fish':
        return r(
            [
                (0.15, 0.04),
                (0.1, 0.11),
                (-0.02, 0.15),
                (-0.14, 0.11),
                (-0.21, 0.045),
                (-0.32, 0.15),
                (-0.35, 0.13),
                (-0.3, 0),
                (-0.35, -0.13),
                (-0.32, -0.15),
                (-0.21, -0.045),
                (-0.14, -0.12),
                (-0.02, -0.155),
                (0.1, -0.11),
                (0.15, -0.04),
            ],
            3,
        )
    if kind == 'bone':
        return r(
            [
                (0.13, 0.04),
                (0.2, 0.06),
                (0.215, 0.13),
                (0.15, 0.165),
                (0.07, 0.1),
                (-0.17, 0.09),
                (-0.23, 0.165),
                (-0.31, 0.14),
                (-0.32, 0.06),
                (-0.28, 0),
                (-0.32, -0.06),
                (-0.31, -0.14),
                (-0.23, -0.165),
                (-0.17, -0.09),
                (0.07, -0.1),
                (0.15, -0.165),
                (0.215, -0.13),
                (0.2, -0.06),
                (0.13, -0.04),
            ],
            3,
        )
    if kind == 'slice':
        return r([(0.17, 0.035), (-0.28, 0.2), (-0.33, 0.18), (-0.352, 0), (-0.33, -0.18), (-0.28, -0.2), (0.17, -0.035)], 3)
    return r(instruments.body_outline(kind == 'bass'), 4)


HORN = dict(
    fish=(0.08, 0.115),
    bone=(0.17, 0.14),
    slice=(-0.02, 0.1),
    vee=(0.02, 0.095),
    bolt=(0.2, 0.15),
    round=(0.12, 0.11),
    block=(0.215, 0.13),
    offset=(0.243, 0.132),
    bass=(0.298, 0.137),
)
TAIL = dict(
    fish=(-0.29, 0.1),
    bone=(-0.27, 0.13),
    slice=(-0.3, 0.15),
    vee=(-0.3, 0.19),
    bolt=(-0.24, 0.19),
    round=(-0.28, 0),
    block=(-0.31, 0.03),
    offset=(-0.2, 0.03),
    bass=(-0.24, 0.03),
)


def axe(B, kind, bass, color, trim=DK):
    p = instruments.Parts(B)
    q = instruments.Parts(B)
    I = M.Identity(4)
    T = lambda x, y, z: M.Translation((x, y, z))
    o = shapes(kind)
    th = 0.045
    sc = 0.864 if bass else 0.648
    br = -0.1 if bass else -0.085
    nut = br + sc
    n = 4 if bass else 6
    p.slab('paint', o, I, -th, 0.0, Lc(color), 0.008, instruments.shade(Lc(color), 0.5))
    # guard: a clean shape following the lower half
    g = instruments.rounded(
        [(0.12, 0.032), (-0.02, 0.04), (-0.13, 0.032), (-0.15, -0.03), (-0.12, -0.085), (-0.03, -0.075), (0.05, -0.082), (0.1, -0.05)], 3
    )
    if kind in ('vee', 'slice'):
        g = instruments.rounded([(0.13, 0.03), (-0.09, 0.03), (-0.12, -0.03), (-0.2, -0.105), (-0.17, -0.125), (0.02, -0.07), (0.13, -0.03)], 3)
    p.slab('matte', g, I, -0.001, 0.003, Lc(trim))
    wide = 0.062 if not bass else 0.068
    for x in (-0.035, 0.045) if not bass else (-0.03, 0.055):
        p.box('matte', (0.03, wide + 0.014, 0.011), T(x, 0, 0.006), Lc(IV if trim == DK else DK))
        p.box('matte', (0.01, wide, 0.012), T(x, 0, 0.0075), Lc(DK if trim == DK else CR))
    p.box('matte', (0.034, wide + 0.012, 0.014), T(br, 0, 0.008), Lc(CR))
    for x, y in ((-0.155, -0.06), (-0.115, -0.095)) if kind != 'vee' else ((-0.17, -0.085), (-0.22, -0.12)):
        p.lathe('matte', [(0.0155, 0), (0.0155, 0.011), (0.011, 0.017), (0, 0.017)], T(x, y, 0.003), Lc(GD), 14)
    disc = lambda x, y, r_, c_, h=0.004: p.lathe('matte', [(r_, 0), (r_, h), (0, h)], T(x, y, 0), Lc(c_), 22)
    if kind == 'fish':
        disc(0.075, 0.075, 0.026, IV, 0.005)
        disc(0.082, 0.077, 0.013, DK, 0.008)
        [
            p.box('matte', (0.075 - 0.012 * i, 0.009, 0.005), T(-0.265, -0.05 + 0.05 * i, 0.001) @ M.Rotation((i - 1) * -0.5, 4, 'Z'), Lc(trim))
            for i in range(3)
        ]
    if kind == 'slice':
        p.slab(
            'matte',
            instruments.rounded([(-0.275, 0.203), (-0.335, 0.185), (-0.358, 0), (-0.335, -0.185), (-0.275, -0.203), (-0.298, 0)], 3),
            I,
            -0.05,
            0.012,
            Lc('#c9793a'),
        )
        for x, y, r_ in ((-0.03, 0.052, 0.026), (-0.16, 0.085, 0.034), (-0.235, 0.02, 0.028), (-0.235, -0.09, 0.0), (-0.24, 0.125, 0.022)):
            if r_:
                disc(x, y, r_, '#d8294e', 0.006)
                disc(x + 0.006, y + 0.006, r_ * 0.3, '#ff7a6a', 0.0075)
    # neck
    s = 0.09
    w0, w1 = (0.06, 0.046) if bass else (0.056, 0.044)
    W = lambda x: w0 + (w1 - w0) * (x - s) / (nut - s)
    rings = []
    for x in (s, s + 0.05, nut):
        w = W(x) / 2
        rings.append([p.vert('matte', I, (x, w * math.cos(a), 0.004 - 0.024 * math.sin(a))) for a in [math.pi * i / 7 for i in range(8)]])
    for a, b in zip(rings, rings[1:]):
        for k in range(7):
            p.face('matte', (a[k], a[k + 1], b[k + 1], b[k]), Lc(WD))
    p.slab('matte', [(s - 0.02, -w0 / 2), (nut, -w1 / 2), (nut, w1 / 2), (s - 0.02, w0 / 2)], I, 0.003, 0.0115, Lc(RW))
    for f in range(1, 17):
        x = nut - sc * (1 - 2 ** (-f / 12))
        if x < s:
            break
        q.box('matte', (0.0032, W(x) - 0.002, 0.0018), T(x, 0, 0.0118), Lc(CR))
        if f in (3, 5, 7, 9, 12, 15):
            m = nut - sc * (1 - 2 ** (-(f - 0.5) / 12))
            q.box('matte', (0.013 if f < 12 else 0.02, 0.02, 0.0012), T(m, 0, 0.012), Lc(IV))
    p.box('matte', (0.008, w1 + 0.004, 0.012), T(nut + 0.003, 0, 0.009), Lc(IV))
    # head
    L = 0.2 if not bass else 0.235
    if kind in ('vee', 'bolt'):
        h = [(nut, -0.022), (nut + 0.05, -0.045), (nut + L, -0.012), (nut + L + 0.03, 0.02), (nut + L * 0.7, 0.04), (nut + 0.05, 0.05), (nut, 0.022)]
    elif kind in ('round',):
        h = [
            (nut, -0.022),
            (nut + 0.035, -0.045),
            (nut + L * 0.85, -0.05),
            (nut + L * 0.92, -0.02),
            (nut + L * 0.86, 0),
            (nut + L * 0.92, 0.02),
            (nut + L * 0.85, 0.05),
            (nut + 0.035, 0.045),
            (nut, 0.022),
        ]
    else:
        h = [
            (nut, -0.022),
            (nut + 0.04, -0.03),
            (nut + L * 0.8, -0.036),
            (nut + L, -0.012),
            (nut + L * 0.95, 0.028),
            (nut + L * 0.7, 0.05),
            (nut + 0.05, 0.045),
            (nut, 0.022),
        ]
    p.slab('paint', instruments.rounded(h, 3), I, -0.012, 0.006, instruments.shade(Lc(color), 0.92), 0.003, instruments.shade(Lc(color), 0.5))
    posts = []
    for k in range(n):
        if kind == 'round':
            sd = 1 if k < n / 2 else -1
            j = k if k < n / 2 else n - 1 - k
            x = nut + 0.05 + j * 0.046 * (1 if not bass else 1.7)
            y = 0.026 * sd
        else:
            sd = 1
            x = nut + 0.036 + k * (0.026 if not bass else 0.046)
            y = 0.026 - 0.004 * k * (6 / n) * 0.6
        posts.append((x, y))
        p.lathe('matte', [(0.0075, 0), (0.0075, 0.012), (0, 0.012)], T(x, y, 0.006), Lc(CR), 10)
        p.box('matte', (0.017 if not bass else 0.026, 0.024, 0.011), T(x, y + sd * (0.034 if kind == 'round' else 0.037), -0.003), Lc(CR))
    for k in range(n):
        t = k / (n - 1) - 0.5
        a = V((br, t * wide * 0.86, 0.0185))
        b = V((nut + 0.003, t * (w1 - 0.01), 0.0165))
        e = posts[k] if kind == 'round' else posts[n - 1 - k]
        q.path('matte', [a, b, V((e[0], e[1], 0.0145))], 0.0013 if not bass else 0.0019, Lc('#ffffff'), 4)
    put(p, 'gx')
    put(q, 'str')
    return nut


def ribbon(points, width, mt, body):
    """A strap: laid over `body` (a tree) along points, each kept just clear of the cloth."""
    P = [V(a) for a in points]
    Q = []
    for i in range(len(P) - 1):
        a, b = P[max(0, i - 1)], P[i]
        c, d = P[i + 1], P[min(len(P) - 1, i + 2)]
        for s in range(8):
            t = s / 8
            Q.append(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t**3))
    Q.append(P[-1])
    out = []
    for i, q in enumerate(Q):
        n = V((0, -1, 0))
        if 0 < i < len(Q) - 1:
            co, nn, _, dist = body.find_nearest(q)
            if co:
                n = nn
                side = (q - co).dot(nn)
                if side < 0.011 or dist < 0.05:
                    q = co + nn * 0.011
        out.append((q, n))
    out[0] = (out[0][0], out[1][1])
    out[-1] = (out[-1][0], out[-2][1])
    for _ in range(4):
        out = (
            [out[0]]
            + [
                ((out[i - 1][0] + out[i][0] * 2 + out[i + 1][0]) / 4, (out[i - 1][1] + out[i][1] * 2 + out[i + 1][1]).normalized())
                for i in range(1, len(out) - 1)
            ]
            + [out[-1]]
        )
    v = []
    f = []
    for i, (q, n) in enumerate(out):
        t = (out[min(i + 1, len(out) - 1)][0] - out[max(i - 1, 0)][0]).normalized()
        s = t.cross(n).normalized() * width / 2
        for e in (q - s, q, q + s):
            co, nn, _, dist = body.find_nearest(e)
            if 1 < i < len(out) - 2 and co and (e - co).dot(nn) < 0.013:
                e = co + nn * 0.013
            v.append(e)
        if i:
            f += [(3 * i - 3, 3 * i - 2, 3 * i + 1, 3 * i), (3 * i - 2, 3 * i - 1, 3 * i + 2, 3 * i + 1)]
    me = bpy.data.meshes.new('strap')
    me.from_pydata(v, [], f)
    o = bpy.data.objects.new('strap', me)
    here().objects.link(o)
    me.materials.append(mt)
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    m = o.modifiers.new('t', 'SOLIDIFY')
    m.thickness = 0.007
    m.offset = 0
    return o


def mike(at_, d, retro=False):
    p = instruments.Parts(instruments.frame(at_, V(d)))
    I = M.Identity(4)
    p.lathe('matte', [(0, -0.115), (0.017, -0.115), (0.0185, -0.1), (0.0185, -0.08)], I, Lc(GD), 14)
    p.lathe('matte', [(0.0185, -0.08), (0.0195, 0.0), (0.0235, 0.075), (0, 0.075)], I, Lc(DK), 14)
    p.lathe('matte', [(0, 0.072), (0.03, 0.074), (0.031, 0.088), (0, 0.09)], I, Lc(GD), 16)
    b = [(0.036 * math.cos(a), 0.122 + 0.038 * math.sin(a)) for a in [math.radians(x) for x in range(-60, 91, 15)]]
    p.lathe('matte', b, I, Lc(CR), 16)
    p.lathe('matte', [(0.0365, 0.116), (0.0385, 0.118), (0.0385, 0.127), (0.0365, 0.129)], I, Lc('#8b84a8'), 16)
    put(p, 'gm')


def beat(at_, d):
    """A stick: held at the origin, its tip .3 away."""
    p = instruments.Parts(instruments.frame(at_, V(d)))
    p.lathe(
        'matte',
        [(0, -0.12), (0.0095, -0.118), (0.0095, 0.1), (0.006, 0.262), (0.0055, 0.272), (0.0095, 0.284), (0.0085, 0.298), (0, 0.303)],
        M.Identity(4),
        Lc('#ffdca6'),
        10,
    )
    put(p, 'gs')


def tub(p, top, ax, r, h, col, lug=6, head=IV):
    m = instruments.frame(V(top), V(ax))
    L = Lc
    p.lathe('matte', [(0, 0.0), (r - 0.006, 0.0), (r - 0.006, -0.004)], m, L(head), 28)
    p.lathe('paint', [(r, -0.004), (r, -h + 0.004)], m, L(col), 28)
    p.lathe('matte', [(r - 0.004, -h), (0, -h)], m, L(head), 28)
    for z in (0, -h + 0.026):
        p.lathe('matte', [(r - 0.004, z + 0.004), (r + 0.011, z + 0.004), (r + 0.011, z - 0.026), (r - 0.004, z - 0.026)], m, L(CR), 28)
    for i in range(lug):
        a = TAU * (i + 0.5) / lug
        p.box('matte', (0.02, 0.024, min(0.08, h * 0.45)), m @ M.Rotation(a, 4, 'Z') @ M.Translation((r + 0.008, 0, -h / 2)), L(CR))


def plate(p, c, n, r):
    m = instruments.frame(V(c), V(n))
    L = Lc
    G2 = '#ffb52e'
    p.lathe('matte', [(0, 0.034), (r * 0.13, 0.031), (r * 0.2, 0.014)], m, L('#ffe07a'), 30)
    p.lathe('matte', [(r * 0.2, 0.014), (r * 0.58, 0.009)], m, L(GD), 30)
    p.lathe('matte', [(r * 0.58, 0.009), (r * 0.64, 0.008)], m, L('#e8952a'), 30)
    p.lathe('matte', [(r * 0.64, 0.008), (r, -0.004), (r * 0.98, -0.009), (0, 0.004)], m, L(GD), 30)
    p.lathe('matte', [(0.013, 0.03), (0.013, 0.055), (0, 0.055)], m, L(DK), 10)


def stand(p, x, y, z, top):
    L = Lc
    b = V((x, y, 0.0))
    p.tube('matte', b + V((0, 0, 0.16)), b + V((0, 0, z)), 0.012, L(CR), 8)
    p.tube('matte', b + V((0, 0, z)), V(top), 0.0095, L(CR), 8)
    p.tube('matte', b + V((0, 0, z - 0.035)), b + V((0, 0, z + 0.02)), 0.02, L('#8b84a8'), 10)
    for i in range(3):
        a = TAU * i / 3 + 0.5 + x
        f = b + V((math.cos(a) * 0.24, math.sin(a) * 0.24, 0.012))
        p.tube('matte', b + V((0, 0, 0.36)), f, 0.0095, L(CR), 8)
        p.tube('matte', f + V((0, 0, -0.01)), f + V((0, 0, 0.028)), 0.016, L(DK), 8)


KIT = dict(
    snare=V((0.07, -0.42, 0.755)),
    ride=V((-0.6, -0.48, 1.0)),
    hat=V((0.48, -0.52, 0.9)),
    crash=V((0.6, -0.95, 1.36)),
    crash2=V((-0.62, -1.02, 1.42)),
    seat=0.6,
)


def drums(color, logo=IV):
    p = instruments.Parts(M.Identity(4))
    L = Lc
    kr = 0.29
    k = V((-0.06, -0.62, kr + 0.02))
    p.lathe('matte', [(0, 0.5), (0.15, 0.5), (0.18, 0.52), (0.18, 0.56), (0.14, 0.585), (0, 0.59)], M.Translation((0, 0.07, 0)), L(DK), 24)
    p.tube('matte', (0, 0.07, 0.2), (0, 0.07, 0.5), 0.018, L(CR), 8)
    for i in range(3):
        a = TAU * i / 3 + 1.57
        p.tube('matte', (0, 0.07, 0.3), (math.cos(a) * 0.25, 0.07 + math.sin(a) * 0.25, 0.012), 0.011, L(CR), 8)
    # kick, lying down
    f = instruments.frame(V((k.x, k.y - 0.4, k.z)), V((0, -1, 0)))
    p.lathe('paint', [(kr, 0.0), (kr, -0.4)], f, L(color), 36)
    for z in (0.004, -0.37):
        p.lathe('matte', [(kr - 0.004, z), (kr + 0.016, z), (kr + 0.016, z - 0.034), (kr - 0.004, z - 0.034)], f, L(color if 0 else CR), 36)
    p.lathe('matte', [(0, 0.0), (kr - 0.004, 0.0)], f, L(DK), 36)
    p.lathe('matte', [(0, -0.4), (kr - 0.004, -0.4)], f, L(IV), 36)
    for i in range(8):
        a = TAU * (i + 0.5) / 8
        p.box('matte', (0.022, 0.026, 0.11), f @ M.Rotation(a, 4, 'Z') @ M.Translation((kr + 0.012, 0, -0.19)), L(CR))
    p.lathe('matte', [(0.2, 0.003), (0.222, 0.003)], f, L(logo), 36)
    for i, h in enumerate((0.06, 0.12, 0.17, 0.1, 0.14, 0.07)):
        p.box('matte', (0.022, h, 0.004), f @ M.Translation(((i - 2.5) * 0.042, 0, 0.003)), L(logo)) if abs(
            V((1, 0, 0)).dot((f.to_3x3() @ V((1, 0, 0))))
        ) > 0.5 else p.box('matte', (h, 0.022, 0.004), f @ M.Translation((0, (i - 2.5) * 0.042, 0.003)), L(logo))
    for s in (-1, 1):
        p.tube('matte', (k.x + s * 0.27, k.y - 0.32, 0.2), (k.x + s * 0.39, k.y - 0.4, 0.01), 0.011, L(CR), 8)
    # toms leaning to the player
    p.tube('matte', (k.x, k.y - 0.2, kr * 2), (k.x, k.y - 0.2, 0.76), 0.016, L(CR), 10)
    for s, r, h in ((1, 0.132, 0.16), (-1, 0.15, 0.18)):
        t = V((k.x + s * 0.175, k.y - 0.14, 0.845))
        p.tube('matte', (k.x, k.y - 0.2, 0.74), t + V((-s * 0.05, -0.02, -0.1)), 0.013, L(CR), 8)
        tub(p, t, V((-s * 0.12, 0.42, 1)), r, h, color)
    s = KIT['snare']
    tub(p, s, V((0, 0.08, 1)), 0.17, 0.13, CR, 8)
    stand(p, s.x, s.y, 0.5, (s.x, s.y, s.z - 0.13))
    tub(p, (-0.5, -0.2, 0.66), V((0.05, 0.1, 1)), 0.195, 0.36, color, 6)
    for i in range(3):
        a = TAU * i / 3 + 0.7
        q = V((-0.5 + math.cos(a) * 0.215, -0.2 + math.sin(a) * 0.215, 0))
        p.tube('matte', q + V((0, 0, 0.012)), q + V((0, 0, 0.45)), 0.009, L(CR), 8)
    h = KIT['hat']
    stand(p, h.x, h.y, 0.7, h + V((0, 0, 0.1)))
    plate(p, h, V((0, 0, -1)), 0.17)
    plate(p, h + V((0, 0, 0.012)), V((0, 0.03, 1)), 0.17)
    stand(p, -0.74, -0.72, 0.8, KIT['ride'])
    plate(p, KIT['ride'], V((0.14, -0.06, 1)), 0.235)
    stand(p, 0.72, -1.05, 1.05, KIT['crash'])
    plate(p, KIT['crash'], V((-0.16, -0.16, 1)), 0.2)
    stand(p, -0.76, -1.12, 1.1, KIT['crash2'])
    plate(p, KIT['crash2'], V((0.16, -0.16, 1)), 0.21)
    put(p, 'gk')
