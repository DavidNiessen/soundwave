"""The goofy dozen. Heads are made round c, the head's middle; `more` adds things to the body once it is dressed."""

from cast import *  # noqa: F403


def rm(v):
    return V(v).to_track_quat('Z', 'Y').to_matrix().to_4x4()


def wrapped(name, o, mt, on, lift=0.003):
    return decal(name, o, on, mt, lift, 0.0015, 0.008)


# ---- Crumb, a slice of toast
def hd_toast(c, S):
    def bread(g, d, y):
        return [
            ('+', box(c + V((0, y, 0.0)), (0.135 + g, d, 0.135 + g), 0.03)),
            ('+', both(cone(c + V((0.082, y - d + 0.03, 0.115)), c + V((0.082, y + d - 0.03, 0.115)), 0.072 + g)), 0.03),
            ('&', box(c + V((0, y, 0)), (0.4, d, 0.4), 0.012), 0.01),
        ]

    clay('crust', bread(0.0, 0.056, 0.0), T('#b8672c', 0.15), 0.0042)
    h = clay('head', bread(-0.02, 0.02, -0.05), flat('crumbf', '#ffe0a0'), 0.004)
    clay(
        'butter',
        [
            ('+', box(c + V((-0.045, -0.02, 0.198)), (0.05, 0.045, 0.018), 0.01, M.Rotation(0.16, 4, 'Y'))),
            ('+', tube([c + V((-0.07, -0.066, 0.185)), c + V((-0.074, -0.077, 0.13)), c + V((-0.074, -0.078, 0.105))], [0.016, 0.013, 0.016]), 0.012),
            ('+', tube([c + V((-0.03, -0.066, 0.185)), c + V((-0.028, -0.077, 0.15))], [0.014, 0.013]), 0.012),
        ],
        T('#ffd52e', 0),
        0.0036,
    )
    return h


# ---- Gill, a goldfish in a bowl
def hd_bowl(c, S):
    c = c + V((0, 0.0, 0.01))
    bowl = clay(
        'bowl',
        [('+', ell(c, (0.17, 0.165, 0.155))), ('-', box(c + V((0, 0, 0.2)), (0.3, 0.3, 0.075), 0.0))],
        toon('glass', '#e6f7ff', '#b9dff5', 0.0),
        0.0042,
    )
    wt = clay(
        'head',
        [('+', ell(c, (0.1705, 0.1655, 0.1555))), ('&', box(c + V((0, 0, -0.13)), (0.3, 0.3, 0.19), 0.0))],
        toon('water', '#55bdf2', '#2f8fd6', 0.2),
        0.0042,
        grow=0.002,
    )
    clay('rim', [('+', ring(c + V((0, 0, 0.124)), 0.103, 0.014))], toon('rim', '#ffffff', '#b9dff5', 0.0), 0.0038)
    clay(
        'sand',
        [('+', ell(c, (0.171, 0.166, 0.156))), ('&', box(c + V((0, 0, -0.2)), (0.3, 0.3, 0.093), 0.0))],
        toon('sand', '#ffd98a', '#e8b45e', 0.0),
        0.0042,
        grow=0.005,
    )
    t = tree(wt)
    I = flat('Ink2', INK)
    O = flat('fish', '#ff7a1f')
    O2 = flat('fish2', '#ffb13c')
    W = flat('Wt', '#ffffff')
    f = lambda L: [(x, c.z + z) for x, z in L]
    g = 1.0
    body = lambda e: f(oval(-0.012, 0.0, 0.07 + e, 0.05 + e, 36))
    tail = lambda e: f(
        [
            (0.045, 0.0),
            (0.088 + e, 0.05 + e * 1.4),
            (0.118 + e, 0.046 + e),
            (0.1 + e * 0.6, 0.0),
            (0.118 + e, -0.046 - e),
            (0.088 + e, -0.05 - e * 1.4),
        ]
    )
    fin = lambda e: f([(-0.04 - e, 0.04), (-0.005, 0.082 + e * 1.5), (0.035 + e * 1.3, 0.074 + e), (0.03 + e, 0.03)])
    for sh in (tail, fin, body):
        wrapped('paintd', sh(0.006), I, t, 0.002)
    for sh in (tail, fin, body):
        wrapped('paintd', sh(0), O if sh is body else O2, t, 0.0042)
    wrapped('paintd', f(oval(-0.014, -0.026, 0.05, 0.019, 24)), O2, t, 0.0056)
    wrapped('paintd', f(oval(-0.04, 0.014, 0.025, 0.027, 24)), I, t, 0.0058)
    wrapped('paintd', f(oval(-0.04, 0.014, 0.0205, 0.0225, 24)), W, t, 0.0074)
    wrapped('paintd', f(oval(-0.044, 0.012, 0.0095, 0.011, 16)), I, t, 0.009)
    wrapped('paintd', f(stroke([(0.0, -0.004), (0.017, -0.014), (0.034, -0.006)], [0.003, 0.006, 0.003])), I, t, 0.0074)
    m = (-0.072, -0.014)
    wrapped('paintd', f(oval(*m, 0.0135, 0.015 if S.get('sing') else 0.008, 18)), I, t, 0.0074)
    wrapped('paintd', f(oval(*m, 0.0065, 0.008 if S.get('sing') else 0.003, 14)), flat('Ton', '#ff6a86'), t, 0.009)
    for x, z, r in ((-0.105, 0.012, 0.011), (-0.095, 0.037, 0.007), (0.095, -0.075, 0.008), (0.08, 0.047, 0.006) if 0 else (0.075, 0.0555, 0.004)):
        wrapped('paintd', f(oval(x, z, r, r, 16)), W, t, 0.004)
    b = tree(bowl)
    wrapped('paintd', f(stroke([(-0.105, 0.085), (-0.128, 0.066)], [0.012, 0.01])), W, b, 0.003)
    wrapped('paintd', f(stroke([(-0.14, 0.03), (-0.148, -0.01), (-0.142, -0.05)], [0.004, 0.0125, 0.004])), W, t, 0.0045)
    clay(
        'weed',
        [
            ('+', tube([c + V((-0.085, -0.12, -0.1)), c + V((-0.098, -0.135, -0.065)), c + V((-0.085, -0.15, -0.035))], [0.012, 0.01, 0.003])),
            ('+', tube([c + V((-0.06, -0.13, -0.1)), c + V((-0.05, -0.147, -0.07)), c + V((-0.06, -0.158, -0.05))], [0.011, 0.009, 0.003])),
        ],
        T('#38b86a', 0),
        0.0032,
    )
    return wt


# ---- Gary, a pigeon with a job
def hd_pigeon(c, S):
    G = '#8f9bc4'
    h = clay(
        'head',
        [('+', ell(c + V((0, 0.01, 0.03)), (0.1, 0.115, 0.1))), ('+', cone(c + V((0, 0.02, -0.03)), c + V((0, 0.03, -0.13)), 0.075, 0.082), 0.05)],
        T(G, 0.2),
        0.004,
    )
    clay(
        'ruff',
        [('+', cone(c + V((0, 0.02, -0.1)), c + V((0, 0.03, -0.165)), 0.09, 0.105), 0.02)]
        + [
            (
                '-',
                cone(
                    c + V((math.sin(a) * 0.125, 0.028 + math.cos(a) * 0.125, -0.215)),
                    c + V((math.sin(a) * 0.115, 0.026 + math.cos(a) * 0.115, -0.15)),
                    0.017,
                    0.005,
                ),
                0.01,
            )
            for a in [TAU * i / 12 for i in range(12)]
        ],
        T('#2fb596', 0.2),
        0.004,
    )
    clay('ruff2', [('+', ring(c + V((0, 0.022, -0.098)), 0.078, 0.017))], T('#a35be0', 0.1), 0.0038)
    op = 0.035 if S.get('sing') else 0.008
    clay(
        'beak', [('+', spike(c + V((0, -0.085, 0.012)), c + V((0, -0.15, 0.008)), c + V((0, -0.205, -0.022)), 0.03), 0.01)], T('#ffb347', 0.0), 0.0032
    )
    clay(
        'beakb',
        [('+', spike(c + V((0, -0.085, -0.012)), c + V((0, -0.135, -0.018 - op * 0.6)), c + V((0, -0.172, -0.024 - op)), 0.022), 0.01)],
        T('#e8862a', 0.0),
        0.0032,
    )
    clay('cere', [('+', both(ell(c + V((0.013, -0.118, 0.034)), (0.018, 0.02, 0.014))))], T('#ffffff', 0), 0.003)
    I = flat('Ink2', INK)
    e = clay('orb', [('+', both(ell(c + V((0.058, -0.078, 0.055)), (0.036, 0.028, 0.038))))], toon('orb', '#ff8a1f', '#d9601a', 0.0), 0.0032)
    t = tree(e)
    for s, dx, dz in ((-1, 0.004, 0.006), (1, -0.012, -0.005)):
        X = s * 0.058 + dx
        wrapped('paintd', oval(X, c.z + 0.055 + dz, 0.0135, 0.015, 18), I, t, 0.002)
        wrapped('paintd', oval(X - 0.005, c.z + 0.061 + dz, 0.0045, 0.005, 12), flat('Wt', '#ffffff'), t, 0.0036)
    clay(
        'tuft',
        sp(
            c,
            [((0, 0.0, 0.12), (-0.01, 0.02, 0.155), (-0.05, 0.05, 0.17), 0.016), ((0.01, 0.02, 0.12), (0.02, 0.05, 0.15), (0.01, 0.1, 0.165), 0.016)],
        ),
        T(G, 0),
        0.0032,
    )
    return h


def tie(up, S, role, sit, b, J):
    clay(
        'tie',
        [
            ('+', ell(up(-0.112 * b**0.5, 0.435), (0.02, 0.014, 0.018))),
            ('+', tube([up(-0.115 * b**0.5, 0.42), up(-0.128 * b**0.5, 0.3), up(-0.12 * b**0.5, 0.2)], [0.011, 0.022, 0.027]), 0.006),
            ('&', box(up(-0.12, 0.3), (0.1, 0.1, 0.13), 0.004)),
        ],
        T(S.get('tiec', '#ff3b57'), 0.1),
        0.0034,
    )


# ---- Chomp, a kid in a dinosaur suit
def hd_dino(c, m, S):
    G = T('#4fc26a', 0.2)
    clay(
        'hood',
        [
            ('+', ell(c + V((0, 0.03, 0.045)), (0.132, 0.142, 0.135))),
            ('+', ell(c + V((0, -0.07, 0.125)), (0.098, 0.1, 0.05)), 0.05),
            ('+', cone(c + V((0, 0.02, -0.07)), c + V((0, 0.02, -0.15)), 0.1, 0.105), 0.05),
            ('-', ell(c + V((0, -0.13, -0.018)), (0.084, 0.1, 0.1)), 0.008),
        ],
        G,
        0.0044,
    )
    clay(
        'fangs',
        [
            (
                '+',
                cone(
                    c + V((x, -0.128 + abs(x) * 0.35 - 0.008 * (abs(x) < 0.03), 0.079 - abs(x) * 0.12)),
                    c + V((x * 0.98, -0.134 + abs(x) * 0.35 - 0.008 * (abs(x) < 0.03), 0.045 - abs(x) * 0.12)),
                    0.0135,
                    0.002,
                ),
            )
            for x in (-0.066, -0.04, -0.0135, 0.0135, 0.04, 0.066)
        ],
        T('#ffffff', 0),
        0.003,
    )
    e = clay('orb', [('+', both(ell(c + V((0.06, -0.045, 0.178)), (0.037, 0.034, 0.04))))], T('#ffffff', 0), 0.0034)
    t = tree(e)
    I = flat('Ink2', INK)
    for s, dx, dz in ((-1, 0.008, 0.0), (1, 0.012, 0.01)):
        wrapped('paintd', oval(s * 0.06 + dx, c.z + 0.18 + dz, 0.013, 0.018, 18), I, t, 0.002)
    clay('nost', [('+', both(ell(c + V((0.03, -0.163, 0.142)), (0.009, 0.006, 0.007))))], T('#2f8f4f', 0), 0.003)
    clay(
        'spines',
        [
            ('+', cone(c + V((0, 0.06 + i * 0.038, 0.19 - i * i * 0.02)), c + V((0, 0.075 + i * 0.055, 0.265 - i * i * 0.03)), 0.034, 0.005))
            for i in range(4)
        ],
        T('#ffc93c', 0.1),
        0.0036,
    )


def dinobody(up, S, role, sit, b, J):
    G = T('#4fc26a', 0.2)
    if not sit:
        clay(
            'dtail',
            [
                (
                    '+',
                    tube(
                        [up(0.08, -0.02), up(0.25, -0.22, 0.05), up(0.36, -0.42, 0.2), up(0.3, -0.52, 0.42), up(0.25, -0.46, 0.56)],
                        [0.12, 0.105, 0.075, 0.045, 0.008],
                    ),
                    0.03,
                )
            ],
            G,
            0.006,
        )
        clay(
            'dsp',
            [
                ('+', cone(V(a), V(a) + V(d), 0.032, 0.004))
                for a, d in (
                    (up(0.3, -0.13, 0.06), (0, 0.05, 0.07)),
                    (up(0.41, -0.32, 0.2), (0.03, 0.05, 0.07)),
                    (up(0.36, -0.47, 0.36), (0.01, 0.03, 0.075)),
                )
            ],
            T('#ffc93c', 0.1),
            0.004,
        )
    t = tree([o for o in here().objects if o.name.startswith('hoodie')][0])
    wrapped('paintd', oval(0, up(0, 0.2).z, 0.088, 0.2, 40, 2.4), T('#ffe9a8', 0.2), t, 0.003)


# ---- Peel, a banana
def hd_banana(c, S):
    h = clay(
        'head',
        [
            (
                '+',
                tube([c + V((0, 0.03, -0.16)), c + V((0, -0.0, 0.0)), c + V((0, 0.0, 0.12)), c + V((0.02, 0.03, 0.24))], [0.112, 0.125, 0.112, 0.05]),
                0.05,
            ),
            ('+', cone(c + V((0.02, 0.03, 0.24)), c + V((0.03, 0.035, 0.3)), 0.03, 0.024), 0.02),
        ],
        T('#ffd52e', 0.2),
        0.0044,
    )
    clay('stem', [('+', cyl(c + V((0.028, 0.034, 0.285)), c + V((0.034, 0.04, 0.335)), 0.03, 0.024))], T('#6a4a2a', 0), 0.0036)
    t = tree(h)
    Y = flat('ban', '#d99a14')
    for s in (-1, 1):
        wrapped(
            'paintd',
            stroke(
                [(s * 0.088, c.z - 0.12), (s * 0.1, c.z + 0.0), (s * 0.082, c.z + 0.12), (s * 0.03 + 0.01, c.z + 0.225)], [0.004, 0.006, 0.006, 0.003]
            ),
            Y,
            t,
            0.0015,
        )
    for x, z, r in ((-0.06, 0.125, 0.008), (0.05, 0.155, 0.011), (0.035, 0.128, 0.005)):
        wrapped('paintd', oval(x, c.z + z, r * 1.5, r, 12), flat('spot', '#8a5a22'), t, 0.0015)
    return h


def peels(up, S, role, sit, b, J):
    o = []
    for a in (
        (math.pi * 0.27, math.pi * 0.75, -math.pi * 0.27, -math.pi * 0.75)
        if role in ('vocals', 'drums')
        else (math.pi * 0.75, -math.pi * 0.75, -math.pi * 0.3)
    ):
        d = lambda r, z: up(-math.cos(a) * r * 0.8 + 0.02, z, math.sin(a) * r * 1.15)
        o.append(('+', tube([d(0.06, 0.6), d(0.15, 0.61), d(0.225, 0.5), d(0.255, 0.36)], [0.03, 0.05, 0.045, 0.006]), 0.015))
    clay('peel', o, T('#ffd52e', 0.2), 0.005)


# ---- Gus, a garden gnome
def h_gnome(c, m, S):
    clay(
        'gnome',
        [
            (
                '+',
                tube(
                    [c + V((0, 0.03, 0.075)), c + V((0, 0.04, 0.2)), c + V((-0.03, 0.05, 0.34)), c + V((-0.11, 0.05, 0.44))],
                    [0.128, 0.092, 0.05, 0.012],
                ),
                0.05,
            ),
            ('-', box(c + V((0, 0, -0.06)), (0.3, 0.3, 0.11), 0.0), 0.01),
            ('+', ring(c + V((0, 0.02, 0.062)), 0.116, 0.021, M.Rotation(-0.1, 4, 'X'), (1, 1.1, 1)), 0.01),
        ],
        T('#ff3b57', 0.24),
        0.0046,
    )
    clay(
        'hair',
        [('+', both(tube([c + V((0.1, 0.0, 0.05)), c + V((0.115, -0.005, -0.03)), c + V((0.105, -0.02, -0.09))], [0.03, 0.034, 0.02])))],
        m,
        0.0038,
    )


def a_bigbeard(c, S):
    s = S.get('sing')
    clay(
        'beard',
        [
            (
                '+',
                tube(
                    [
                        c + V((-0.1, -0.02, -0.02)),
                        c + V((-0.08, -0.075, -0.1)),
                        c + V((0, -0.1, -0.135)),
                        c + V((0.08, -0.075, -0.1)),
                        c + V((0.1, -0.02, -0.02)),
                    ],
                    [0.02, 0.045, 0.055, 0.045, 0.02],
                ),
            ),
            ('+', tube([c + V((0, -0.09, -0.14)), c + V((0, -0.12, -0.22)), c + V((0.015, -0.125, -0.32))], [0.085, 0.07, 0.006]), 0.03),
            (
                '+',
                both(
                    tube(
                        [c + V((0, -0.128, -0.05)), c + V((0.045, -0.125, -0.06)), c + V((0.095, -0.1, -0.05)), c + V((0.115, -0.09, -0.025))],
                        [0.02, 0.023, 0.015, 0.004],
                    )
                ),
                0.006,
            ),
            ('-', ell(c + V((0, -0.15, -0.083)), (0.03, 0.05, 0.026) if s else (0.022, 0.045, 0.009)), 0.004),
        ],
        T(S['hair'], 0),
        0.0036,
    )
    if s:
        clay('mouthin', [('+', ell(c + V((0, -0.11, -0.083)), (0.034, 0.02, 0.03)))], flat('Min', '#5b1028'), 0.0036)


def a_bulb(c, S):
    clay('nose', [('+', ell(c + V((0, -0.142, -0.036)), (0.03, 0.029, 0.027)))], T('#ff9a86', 0), 0.003)


# ---- Mabel, somebody's gran
def h_curlers(c, m, S):
    clay('hair', [*cap(c, 1.04), ('+', both(ell(c + V((0.095, 0.02, -0.02)), (0.035, 0.05, 0.05))), 0.02)], m, 0.0042)
    L = []
    for x, y, z, r in (
        (-0.062, -0.075, 0.105, 0),
        (0, -0.09, 0.118, 0),
        (0.062, -0.075, 0.105, 0),
        (-0.075, -0.015, 0.155, 0.25),
        (0, -0.025, 0.178, 0),
        (0.075, -0.015, 0.155, -0.25),
        (-0.055, 0.07, 0.175, 0.2),
        (0.055, 0.07, 0.175, -0.2),
        (-0.12, 0.015, 0.075, 1.1),
        (0.12, 0.015, 0.075, -1.1),
    ):
        d = V((math.cos(r), 0, math.sin(r))) * 0.024
        L.append((c + V((x, y, z)), d))
    clay('curl', [('+', cyl(p - d, p + d, 0.031, 0.031, 0.007)) for p, d in L], T('#ff7fb5', 0), 0.0036)
    clay('curlin', [('+', cyl(p - d * 1.12, p + d * 1.12, 0.0165, 0.0165, 0.004)) for p, d in L], T('#a8327a', 0), 0.0032)


def a_bigspecs(c, S):
    lens = clay('lens', [('+', both(ell(c + V((0.049, -0.113, -0.004)), (0.045, 0.012, 0.045))))], toon('gl2', '#ffffff', '#d6e6ff', 0.0), 0.003)
    t = tree(lens)
    I = flat('Ink2', INK)
    for s in (-1, 1):
        X = s * 0.049
        wrapped('paintd', oval(X - s * 0.006, c.z - 0.006, 0.021, 0.025, 22), flat('Imab', '#4a8f6a'), t, 0.0015)
        wrapped('paintd', oval(X - s * 0.006, c.z - 0.006, 0.012, 0.015, 18), I, t, 0.003)
        wrapped('paintd', oval(X - s * 0.006 - 0.007, c.z + 0.005, 0.006, 0.007, 12), flat('Wt', '#ffffff'), t, 0.0045)
        wrapped('paintd', stroke([(X - 0.03, c.z + 0.024), (X, c.z + 0.0315), (X + 0.03, c.z + 0.024)], [0.003, 0.006, 0.003]), I, t, 0.0045)
    clay(
        'specs',
        [
            ('+', both(ring(c + V((0.049, -0.118, -0.004)), 0.046, 0.0065, M.Rotation(1.5708 - 0.06, 4, 'X')))),
            ('+', both(cone(c + V((0.088, -0.112, 0.022)), c + V((0.112, -0.108, 0.046)), 0.009, 0.003)), 0.01),
            ('+', both(cone(c + V((0.09, -0.11, 0.008)), c + V((0.11, 0.01, 0.0)), 0.005))),
        ],
        T('#d8294e', 0),
        0.0028,
    )


def pearls(up, S, role, sit, b, J):
    clay(
        'pearl',
        [
            ('+', ell(up(-0.028 - 0.086 * math.cos(a) * 1.05, 0.5 - 0.05 * math.cos(a), 0.082 * math.sin(a)), (0.0135,) * 3))
            for a in [(i - 6) * 0.24 for i in range(13)]
        ],
        T('#ffffff', 0),
        0.003,
    )


def bunny(up, S, role, sit, b, J):
    o = []
    e = []
    for k, w in (('l', 0.38 if not sit else 0.12), ('r', -0.38 if not sit else -0.05)):
        R_ = M.Rotation(w, 4, 'Z')
        q = lambda x, y, z: V((J['F'][k].x, J['F'][k].y, J['dz'])) + R_ @ V((x, y, z))
        o += [('+', tube([q(x, -0.09, 0.11), q(x * 1.5, -0.07, 0.17), q(x * 2.4, -0.03, 0.21)], [0.016, 0.021, 0.01])) for x in (-0.024, 0.024)]
        e += [('+', ell(q(x, -0.186, 0.08), (0.007,) * 3)) for x in (-0.022, 0.022)]
    clay('ears', o, T('#ff9ccb', 0), 0.0036)
    clay('nost', e, flat('Ink2', INK), 0.003)


# ---- Boo, a ghost of the bedsheet kind
def hd_sheet(c, S):
    h = clay(
        'head',
        [
            ('+', ell(c + V((0, 0.0, 0.035)), (0.122, 0.135, 0.128))),
            ('+', tube([c + V((0, 0.0, 0.0)), c + V((0, 0.01, -0.1)), c + V((0, 0.03, -0.22))], [0.12, 0.125, 0.15]), 0.05),
            ('-', box(c + V((0, 0, -0.375)), (0.4, 0.4, 0.13), 0.0), 0.01),
        ],
        T('#ffffff', 0.2),
        0.0046,
    )
    return h


def sheet(up, S, role, sit, b, J):
    W_ = T('#ffffff', 0.2)
    n = 11
    if sit:
        clay(
            'hoodie',
            [('+', ell(up(0, 0.0), (0.18, 0.16, 0.1)))]
            + [
                ('+', cone(up(0, -0.03, s * 0.08), up(0, -0.03, s * 0.08).lerp(J['Kn'][k], 0.72), 0.105, 0.115), 0.08)
                for s, k in ((1, 'l'), (-1, 'r'))
            ],
            W_,
            0.006,
        )
        return
    clay(
        'hoodie',
        [('+', loft([(up(0.01, -0.33), 0.235, 0.165), (up(0.01, 0.0), 0.165, 0.125), (up(0.01, 0.2), 0.14, 0.11)]))]
        + [
            ('-', cone(up(-math.cos(a) * 0.2, -0.37, math.sin(a) * 0.25), up(-math.cos(a) * 0.15, -0.25, math.sin(a) * 0.2), 0.05, 0.008), 0.02)
            for a in [TAU * (i + 0.5) / n for i in range(n)]
        ]
        + [('-', ell(up(0.01, -0.36), (0.2, 0.13, 0.2)), 0.0)],
        W_,
        0.0056,
    )
    t = tree(here().objects[-1])
    wrapped('paintd', [(x, up(0, -0.17).z + z) for x, z in ((0.1, 0.0), (0.15, 0.01), (0.155, -0.045), (0.105, -0.055))], T('#ff9ccb', 0), t, 0.003)


# ---- Flex never misses arm day
def headband(c, S):
    clay('sweat', [('+', ring(c + V((0, 0.022, 0.066)), 0.099, 0.021, M.Rotation(-0.13, 4, 'X'), (1.03, 1.17, 1.15)))], T('#ff3b57', 0), 0.0036)


def h_flat(c, m, S):
    clay('hair', [*cap(c, 1.0), ('+', box(c + V((0, 0.0, 0.17)), (0.088, 0.095, 0.04), 0.02), 0.03)], m, 0.0038)


def pecs(up, S, role, sit, b, J):
    clay(
        'tee2',
        [
            ('+', both(ell(up(-0.075 * b, 0.4, 0.075 * b), (0.082 * b, 0.04 * b, 0.058 * b))), 0.02),
            ('&', box(up(-0.1, 0.37), (0.115 * b, 0.3, 0.1), 0.02), 0.01),
        ],
        T(S['topc']),
        0.0052,
    )


# ---- Spike, a cactus
def ribs(ops, c0, r, z0, z1, n=12):
    return ops + [
        ('-', cone(V((c0.x + math.sin(a) * r, c0.y - math.cos(a) * r, z0)), V((c0.x + math.sin(a) * r, c0.y - math.cos(a) * r, z1)), 0.011), 0.012)
        for a in [TAU * (i + 0.5) / n for i in range(n)]
    ]


def hd_cactus(c, S):
    G = T('#3fae62', 0.2)
    h = clay(
        'head',
        [('+', tube([c + V((0, 0.02, -0.16)), c + V((0, 0.0, -0.02)), c + V((0, 0.0, 0.14))], [0.1, 0.125, 0.115]), 0.05)]
        + [
            (
                '-',
                tube(
                    [
                        c + V((math.sin(a) * 0.137, -math.cos(a) * 0.137, -0.12)),
                        c + V((math.sin(a) * 0.137, -math.cos(a) * 0.137, 0.12)),
                        c + V((math.sin(a) * 0.07, -math.cos(a) * 0.07, 0.262)),
                    ],
                    [0.014] * 3,
                ),
                0.014,
            )
            for a in [TAU * (i + 0.5) / 11 for i in range(11)]
            if abs(a) > 0.75 and abs(a - TAU) > 0.75
        ],
        G,
        0.0042,
    )
    clay(
        'bud',
        [
            ('+', tube([c + V((0.1, 0.02, 0.0)), c + V((0.2, 0.02, 0.01)), c + V((0.215, 0.02, 0.11))], [0.036, 0.042, 0.04]), 0.03),
            ('+', tube([c + V((-0.1, 0.02, 0.06)), c + V((-0.185, 0.02, 0.08)), c + V((-0.195, 0.02, 0.15))], [0.032, 0.036, 0.033]), 0.03),
        ],
        G,
        0.004,
    )
    f = c + V((0.02, -0.01, 0.262))
    clay(
        'petal',
        [('+', ell(f + V((math.sin(a) * 0.045, -math.cos(a) * 0.045, 0.012)), (0.034, 0.034, 0.014)), 0.0) for a in [TAU * i / 6 for i in range(6)]],
        T('#ff5fa2', 0),
        0.0032,
    )
    clay('pist', [('+', ell(f + V((0, 0, 0.02)), (0.026, 0.026, 0.02)))], T('#ffc93c', 0), 0.003)
    n = []
    for x, z in (
        (-0.085, 0.12),
        (-0.03, 0.17),
        (0.05, 0.16),
        (0.09, 0.1),
        (-0.1, -0.09),
        (0.1, -0.1),
        (-0.06, -0.14),
        (0.06, -0.14),
        (0.1, 0.02),
        (-0.105, 0.01),
    ):
        y = -math.sqrt(max(0.0004, 0.0155 - x * x))
        p = c + V((x, y + (0.015 if z > 0.14 else 0), z))
        d = V((x * 3, y * 3, 0.1)).normalized()
        n += [('+', cone(p - d * 0.005, p + (d + V((s * 0.45, 0, 0.2 * s))).normalized() * 0.03, 0.0055, 0.0014)) for s in (-1, 1)]
    clay('needle', n, flat('ndl', '#fff6e3'), 0.0022)
    return h


def pot(up, S, role, sit, b, J):
    P = T('#d9713c', 0.2)
    clay(
        'tee2',
        [('+', cyl(up(0.012, 0.445), up(0.012, 0.5), 0.205, 0.215, 0.012)), ('-', cyl(up(0.012, 0.485), up(0.012, 0.56), 0.17, 0.17, 0.01), 0.0)],
        P,
        0.005,
    )
    clay('soil', [('+', ell(up(0.012, 0.48), (0.175, 0.175, 0.022)))], T('#5a3524', 0.1), 0.005)


# ---- Suds, straight out of the bath
def h_shower(c, m, S):
    h = clay(
        'shcap',
        [
            ('+', ell(c + V((0, 0.045, 0.115)), (0.155, 0.16, 0.12))),
            ('-', box(c + V((0, 0, -0.05)), (0.3, 0.3, 0.1), 0.0), 0.02),
            ('+', ring(c + V((0, 0.022, 0.058)), 0.112, 0.017, M.Rotation(-0.12, 4, 'X'), (1.03, 1.12, 1.2)), 0.008),
        ],
        T('#5bc4ff', 0.15),
        0.0042,
    )
    t = tree(h)
    W = flat('Wt', '#ffffff')
    for x, z in ((-0.09, 0.12), (-0.03, 0.155), (0.04, 0.12), (0.1, 0.14), (-0.055, 0.2), (0.02, 0.205), (0.075, 0.19)):
        wrapped('paintd', oval(x, c.z + z, 0.0145, 0.0145, 16), W, t, 0.002)


def a_duck(c, S):
    d = c + V((0.0, 0.03, 0.235))
    clay(
        'duck',
        [
            ('+', ell(d + V((0, 0.0, 0.03)), (0.062, 0.07, 0.042))),
            ('+', ell(d + V((0, -0.035, 0.098)), (0.043, 0.043, 0.042)), 0.012),
            ('+', cone(d + V((0, 0.055, 0.045)), d + V((0, 0.1, 0.08)), 0.025, 0.006), 0.02),
            ('+', both(ell(d + V((0.058, 0.005, 0.04)), (0.014, 0.035, 0.022))), 0.006),
        ],
        T('#ffd52e', 0.1),
        0.0034,
    )
    clay('bill', [('+', ell(d + V((0, -0.083, 0.092)), (0.022, 0.024, 0.009)))], T('#ff7a1f', 0), 0.0028)
    clay('nost', [('+', both(ell(d + V((0.02, -0.07, 0.112)), (0.0065, 0.005, 0.008))))], flat('Ink2', INK), 0.0024)


def a_foam(c, S):
    import random

    R = random.Random(5)
    o = []
    for i in range(15):
        a = -1.45 + 2.9 * i / 14
        o.append(
            (
                '+',
                ell(
                    c + V((math.sin(a) * 0.088, -0.015 - math.cos(a) * 0.085, -0.088 - math.cos(a) * 0.045 + R.uniform(-0.008, 0.008))),
                    (R.uniform(0.024, 0.034),) * 3,
                ),
                0.006,
            )
        )
    for x, z in ((-0.03, -0.165), (0.02, -0.17), (0.0, -0.195)):
        o.append(('+', ell(c + V((x, -0.085, z)), (0.03,) * 3), 0.006))
    clay(
        'foam',
        o
        + [
            ('+', both(ell(c + V((0.026, -0.122, -0.056)), (0.026, 0.014, 0.0115))), 0.005),
            ('-', ell(c + V((0, -0.15, -0.08)), (0.026, 0.05, 0.022 if S.get('sing') else 0.0105)), 0.003),
        ],
        T('#ffffff', 0),
        0.0034,
    )
    if S.get('sing'):
        clay('mouthin', [('+', ell(c + V((0, -0.1, -0.08)), (0.03, 0.018, 0.026)))], flat('Min', '#5b1028'), 0.0036)


def sash(up, S, role, sit, b, J):
    clay(
        'belt2',
        [
            ('+', ring(up(0, 0.075), 0.128 * b, 0.019, None, (1.08, 0.84, 1.3))),
            ('+', tube([up(-0.115 * b, 0.075, 0.03), up(-0.15, 0.0, 0.06), up(-0.15, -0.1, 0.05)], [0.016, 0.018, 0.02]), 0.01),
            ('+', tube([up(-0.115 * b, 0.075, 0.03), up(-0.155, 0.0, 0.0), up(-0.15, -0.07, -0.005)], [0.016, 0.018, 0.02]), 0.01),
        ],
        T('#5bc4ff', 0.1),
        0.0042,
    )


# ---- Boxy, a robot (cardboard)
def hd_box(c, S):
    K = '#d9a066'
    h = clay('head', [('+', box(c + V((0, 0.0, 0.02)), (0.145, 0.135, 0.14), 0.008))], T(K, 0.24), 0.0042)
    m = T(K, 0.24)
    m2 = T('#b87a42', 0.1)
    clay(
        'flap',
        [
            ('+', box(c + V((-0.195, 0.0, 0.185)), (0.062, 0.13, 0.005), 0.003, M.Rotation(0.6, 4, 'Y'))),
            ('+', box(c + V((0.19, 0.0, 0.2)), (0.062, 0.13, 0.005), 0.003, M.Rotation(-0.85, 4, 'Y'))),
            ('+', box(c + V((0, 0.17, 0.205)), (0.14, 0.055, 0.005), 0.003, M.Rotation(0.9, 4, 'X'))),
        ],
        m2,
        0.0034,
    )
    h = clay('front', [('+', box(c + V((0, -0.134, 0.02)), (0.143, 0.0035, 0.138), 0.002))], flat('card', '#dba46b'), 0.0032)
    t = tree(h)
    I = flat('Ink2', INK)
    wrapped(
        'paintd',
        [
            (-0.024, c.z + 0.158),
            (0.024, c.z + 0.158),
            (0.024, c.z + 0.1),
            (0.012, c.z + 0.108),
            (0.0, c.z + 0.099),
            (-0.012, c.z + 0.108),
            (-0.024, c.z + 0.1),
        ],
        flat('tape', '#f3dfb8'),
        t,
        0.0015,
    )
    clay('knob', [('+', both(cyl(c + V((0.143, 0.0, 0.01)), c + V((0.168, 0.0, 0.01)), 0.042, 0.036)))], T('#8b84a8', 0), 0.0034)
    clay('ant', [('+', cone(c + V((0.05, 0.0, 0.15)), c + V((0.06, 0.0, 0.29)), 0.006))], T('#c9c2dd', 0), 0.003)
    clay('antb', [('+', ell(c + V((0.06, 0.0, 0.305)), (0.025,) * 3))], T('#ff3b57', 0), 0.003)
    f = lambda L: [(x, c.z + z) for x, z in L]
    wrapped('paintd', f(oval(-0.062, 0.035, 0.036, 0.036, 30)), I, t, 0.0015)
    wrapped('paintd', f(oval(-0.062, 0.035, 0.028, 0.028, 30)), flat('Wt', '#ffffff'), t, 0.003)
    wrapped('paintd', f(oval(-0.054, 0.031, 0.011, 0.011, 16)), I, t, 0.0045)
    wrapped('paintd', f([(0.03, 0.064), (0.092, 0.064), (0.092, 0.006), (0.03, 0.006)]), I, t, 0.0015)
    wrapped('paintd', f([(0.038, 0.056), (0.084, 0.056), (0.084, 0.014), (0.038, 0.014)]), flat('Wt', '#ffffff'), t, 0.003)
    wrapped('paintd', f(oval(0.066, 0.031, 0.01, 0.01, 16)), I, t, 0.0045)
    z = -0.065
    H = 0.028 if S.get('sing') else 0.017
    wrapped('paintd', f([(-0.07, z + H), (0.07, z + H), (0.07, z - H), (-0.07, z - H)]), I, t, 0.0015)
    for i in range(6):
        a = -0.063 + i * 0.0214
        wrapped(
            'paintd',
            f([(a, z + H - 0.006), (a + 0.0175, z + H - 0.006), (a + 0.0175, z - H + 0.006), (a, z - H + 0.006)]),
            flat('Wt', '#ffffff') if not S.get('sing') else flat('Led', '#ffc93c'),
            t,
            0.003,
        )
    return h


def boxbody(up, S, role, sit, b, J):
    t = tree([o for o in here().objects if o.name.startswith('hoodie')][0])
    z = up(0, 0.37).z
    for x, c_ in ((-0.06, '#ff3b57'), (-0.02, '#ffc93c'), (0.02, '#5fc9a0')):
        wrapped('paintd', oval(x, z, 0.0135, 0.0135, 16), flat('Ink2', INK), t, 0.002)
        wrapped('paintd', oval(x, z, 0.0095, 0.0095, 16), flat('k' + c_, c_), t, 0.0035)


G_ = [
    dict(
        id='crumb',
        name='Crumb',
        leg=0.84,
        headf=hd_toast,
        hairdo=h_none,
        hair='#b8672c',
        brow='#7a3d18',
        fk=(1.2, 0, 0.032),
        eyes='goofy',
        mouth='buck',
        beard=1,
        skin='#ffdf9e',
        glove='#ffffff',
        iris='#2b1512',
        top='hoodie',
        topc='#ff5a4a',
        cuff='#ffffff',
        legs='baggy',
        legc='#3f6fd8',
        shoe='#ffd52e',
        sole='#ffffff',
        shoeb=1.25,
        guitar='slice',
        bass='slice',
        inst='#ffc93c',
        trim='#8a2a22',
        strap='#ffffff',
        pose='open',
        logo='#ff5a4a',
        fz=0.02,
        fw=1.12,
    ),
    dict(
        id='gill',
        name='Gill',
        leg=0.9,
        shoeh=0.12,
        headf=hd_bowl,
        nofeat=1,
        mouthat=(-0.075, -0.175, -0.004),
        hairdo=h_none,
        hair='#ffffff',
        skin='#ffc39c',
        iris='#000000',
        glove='#ffffff',
        top='tee',
        topc='#1f9fb0',
        cuff='#ffc93c',
        legs='shorts',
        legc='#ff7a4a',
        shoe='#ffd52e',
        sole='#ff7a1f',
        shoeb=1.3,
        socks='#ffffff',
        sockh=0.3,
        guitar='fish',
        bass='fish',
        inst='#ff7a4a',
        trim='#ffffff',
        strap='#ffffff',
        pose='open',
        logo='#1f9fb0',
        fz=0.0,
        fw=1.12,
    ),
    dict(
        id='gary',
        name='Gary',
        leg=0.82,
        shoeh=0.12,
        belly=0.01,
        headf=hd_pigeon,
        nofeat=1,
        mouthat=(0, -0.19, -0.045),
        hairdo=h_none,
        hair='#8f9bc4',
        skin='#ffffff',
        glove='#8f9bc4',
        iris='#ff8a1f',
        top='suit',
        topc='#3a4a7a',
        tee='#ffffff',
        turtle=1,
        cuff='#ffffff',
        open=1.1,
        more=(tie,),
        legs='skinny',
        legc='#3a4a7a',
        shoe='#ff8a1f',
        sole='#d9601a',
        shoeb=1.2,
        guitar='round',
        bass='block',
        inst='#a35be0',
        strap='#2fb596',
        pose='two',
        logo='#a35be0',
        tall=0.97,
        bulk=1.05,
        waist=1.15,
    ),
    dict(
        id='chomp',
        name='Chomp',
        skin='#ffd3b0',
        iris='#5a3524',
        hair='#a8562a',
        hairdo=lambda c, m, S: (
            clay(
                'hair',
                sp(
                    c,
                    [((x, -0.085, 0.085), (x + 0.012, -0.118, 0.06), (x - 0.014, -0.122, 0.034), 0.024) for x in (-0.05, -0.015, 0.02, 0.055)],
                    0.006,
                ),
                m,
                0.0036,
            ),
            hd_dino(c, m, S),
        ),
        eyes='round',
        mouth='buck',
        freck=1,
        fk=(1.12, 0, 0.006),
        leg=0.72,
        top='hoodie',
        topc='#4fc26a',
        cuff='#4fc26a',
        legs='baggy',
        legc='#4fc26a',
        more=(dinobody,),
        bulk=0.98,
        tall=0.98,
        hs=1.2,
        shoe='#4fc26a',
        sole='#ffc93c',
        lace='#ffffff',
        shoeb=1.35,
        guitar='bone',
        bass='bone',
        inst='#fff6e3',
        trim='#ff8a3c',
        strap='#ff8a3c',
        pose='open',
        logo='#4fc26a',
        fz=0.05,
        fw=1.2,
    ),
    dict(
        id='peel',
        name='Peel',
        headf=hd_banana,
        fk=(1.22, 0, 0.02),
        hairdo=h_none,
        hair='#8a5a22',
        brow='#5a3a14',
        eyes='sleepy',
        mouth='smirk',
        beard=1,
        skin='#ffd52e',
        glove='#ffffff',
        iris='#2b1512',
        top='sweater',
        topc='#fff3c4',
        cuff='#fff3c4',
        legs='skinny',
        legc='#ffd52e',
        more=(peels,),
        bulk=0.9,
        shoe='#6a4a2a',
        sole='#ffffff',
        shoeh=0.13,
        guitar='vee',
        bass='round',
        inst='#7b4dff',
        strap='#7b4dff',
        pose='point',
        stance=1,
        logo='#ffb52e',
        fz=0.06,
        fw=1.3,
    ),
    dict(
        id='gus',
        name='Gus',
        skin='#ffc39c',
        iris='#3a6fb0',
        hair='#ffffff',
        brow='#c9c2dd',
        hairdo=h_gnome,
        wear=(a_bigbeard, a_bulb),
        beard=1,
        bw=1.4,
        mouth='none',
        eyes='round',
        wide=1.08,
        hs=1.28,
        tall=0.92,
        leg=0.45,
        bulk=1.3,
        waist=1.3,
        arm=1.1,
        hand=1.25,
        top='sweater',
        topc='#3f8fe0',
        legs='baggy',
        legc='#8a5a3a',
        belt='#2b2440',
        shoe='#5a3524',
        sole='#2b1512',
        shoeb=1.4,
        shoeh=0.11,
        guitar='block',
        bass='round',
        inst='#5fc94a',
        strap='#ff3b57',
        pose='horns',
        logo='#ff3b57',
        belly=0.02,
        fz=0.17,
        fw=1.62,
    ),
    dict(
        id='mabel',
        name='Mabel',
        skin='#f3c6ac',
        iris='#4a8f6a',
        hair='#d6cdf0',
        brow='#8b84a8',
        hairdo=h_curlers,
        wear=(a_bigspecs,),
        soft=1,
        jaw=0.034,
        eyes='shut',
        mouth='grin',
        lip='#d8294e',
        hs=1.14,
        tall=0.95,
        leg=0.8,
        bulk=1.02,
        waist=1.15,
        top='jacket',
        topc='#b98cf0',
        tee='#ffe3f0',
        collar='#ffe3f0',
        cuff='#ffe3f0',
        more=(pearls, bunny),
        legs='skirt',
        legc='#5b7bc0',
        tight='#f0c4a4',
        shoe='#ff9ccb',
        sole='#ffffff',
        lace='#ff9ccb',
        shoeb=1.3,
        shoeh=0.1,
        guitar='bolt',
        bass='vee',
        inst='#d8294e',
        strap='#ffffff',
        pose='horns',
        logo='#b98cf0',
        fz=0.02,
        fw=1.1,
    ),
    dict(
        id='boo',
        name='Boo',
        leg=0.8,
        shoeh=0.13,
        headf=hd_sheet,
        fk=(1.2, 0, 0.01),
        hairdo=h_none,
        hair='#ffffff',
        eyes='holes',
        bw=0,
        mouth='wob',
        beard=1,
        skin='#a8623f',
        iris='#000000',
        top='sweater',
        topc='#ffffff',
        cuff='#ffffff',
        more=(sheet,),
        legs='shorts',
        legc='#ffffff',
        tight='#a8623f',
        socks='#5fc9a0',
        sockh=0.35,
        shoe='#ff3b57',
        sole='#ffffff',
        shoeb=1.25,
        guitar='offset',
        bass='vee',
        inst='#2b2440',
        trim='#fff6e3',
        strap='#7b4dff',
        pose='open',
        logo='#2b2440',
        fw=1.05,
    ),
    dict(
        id='flex',
        name='Flex',
        leg=0.8,
        shoeh=0.13,
        skin='#e0915e',
        iris='#3a1e9c',
        hair='#ffc93c',
        brow='#a86a14',
        hairdo=h_flat,
        wear=(headband, lambda c, S: a_tache(c, dict(S, hair='#a86a14'))),
        beard=1,
        jaw=0.046,
        bw=1.3,
        hs=0.8,
        bulk=1.6,
        sh=1.08,
        waist=0.74,
        arm=1.6,
        biceps=1.45,
        hand=1.3,
        top='tank',
        topc='#ff5fa2',
        more=(),
        legs='shorts',
        legc='#5b8bff',
        thigh=0.95,
        socks='#ffffff',
        sockh=0.5,
        shoe='#ffffff',
        sole='#ff3b57',
        guitar='offset',
        bass='bolt',
        inst='#5b8bff',
        trim='#fff6e3',
        strap='#ffffff',
        pose='point',
        mouth='grin',
        eyes='sharp',
        logo='#ff5fa2',
        tall=1.03,
        stance=2,
        hit=1,
        fz=-0.05,
    ),
    dict(
        id='spike',
        name='Spike',
        leg=0.78,
        shoeh=0.13,
        headf=hd_cactus,
        fk=(1.18, 0, 0.0),
        hairdo=h_none,
        hair='#1f6f3a',
        eyes='goofy',
        bw=0.8,
        mouth='wob',
        beard=1,
        skin='#3fae62',
        iris='#5a3524',
        top='tank',
        topc='#d9713c',
        more=(pot,),
        legs='shorts',
        legc='#ffc93c',
        shoe='#ffffff',
        sole='#d9713c',
        socks='#ffffff',
        sockh=0.3,
        guitar='round',
        bass='offset',
        inst='#ff5fa2',
        strap='#ffc93c',
        pose='horns',
        arm=1.15,
        logo='#ff5fa2',
        fz=0.05,
        fw=1.25,
    ),
    dict(
        id='suds',
        name='Suds',
        leg=0.88,
        skin='#ffb99a',
        iris='#3f7a3a',
        hair='#8a5236',
        hairdo=h_shower,
        wear=(a_foam, a_duck),
        beard=1,
        mouth='none',
        eyes='round',
        bulk=1.12,
        waist=1.12,
        top='coat',
        topc='#ffffff',
        tee='#ffb99a',
        collar='#5bc4ff',
        cuff='#5bc4ff',
        more=(sash,),
        legs='shorts',
        legc='#5bc4ff',
        shoe='#5bc4ff',
        sole='#ffffff',
        shoeb=1.25,
        shoeh=0.1,
        guitar='offset',
        bass='round',
        inst='#ff7fb5',
        trim='#fff6e3',
        strap='#5bc4ff',
        pose='two',
        logo='#5bc4ff',
        tall=0.97,
        fz=0.07,
        fw=1.3,
    ),
    dict(
        id='boxy',
        name='Boxy',
        leg=0.75,
        headf=hd_box,
        nofeat=1,
        mouthat=(0, -0.137, -0.065),
        hairdo=h_none,
        hair='#d9a066',
        skin='#c98a5e',
        glove='#8b84a8',
        iris='#000000',
        top='sweater',
        topc='#c9c2dd',
        cuff='#8b84a8',
        more=(boxbody,),
        legs='baggy',
        legc='#8b84a8',
        shoe='#d9a066',
        sole='#5a3524',
        shoeb=1.3,
        guitar='bolt',
        bass='block',
        inst='#ff3b57',
        strap='#ffc93c',
        pose='two',
        logo='#ff3b57',
        fz=0.05,
        fw=1.25,
    ),
]
CAST += G_
BY.update({c['id']: c for c in G_})
