"""The people: faces, hair, what they wear, and `build`, which puts one together playing one part."""

from hands import *  # noqa: F403


def hexs(c):
    return '#%02x%02x%02x' % tuple(max(0, min(255, round(x * 255))) for x in c)


def rgb(h):
    return [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]


def T(h, dots=0.24):
    """A cloth colour and its shadow: darker, and leaning to violet."""
    r, g, b = rgb(h)
    l = 0.3 * r + 0.59 * g + 0.11 * b
    s = (r * 0.72, g * 0.68, b * 0.9) if l > 0.8 else (r * 0.58, g * 0.46, b * 0.7) if l > 0.12 else (r * 0.45, g * 0.38, b * 0.5)
    return toon('T' + h, h, hexs(s), dots)


def skin(h):
    r, g, b = rgb(h)
    return toon('S' + h, h, hexs((r * 0.86, g * 0.64, b * 0.62)), 0.0), hexs((r * 0.86, g * 0.64, b * 0.62))


INK = '#120b1e'


# ------------------------------------------------------------ faces
def face2(c, S):
    c = V(c)
    sk, sh = skin(S['skin'])
    j = S.get('jaw', 0.036)
    wd = S.get('wide', 1.0)
    fem = S.get('soft', False)
    shd = flat('F' + sh, sh)
    h = (
        S['headf'](c, S)
        if S.get('headf')
        else clay(
            'head',
            [
                ('+', ell(c + V((0, 0.012, 0.035)), (0.098 * wd, 0.118, 0.112))),
                ('+', tube([c + V((0, -0.03, -0.02)), c + V((0, -0.062, -0.114))], [0.084 * wd, j]), 0.05),
                ('+', both(cone(c + V((0.066 * wd, -0.01, -0.04)), c + V((j * 0.8, -0.064, -0.108)), 0.028, 0.022)), 0.03),
                ('+', spike(c + V((0, -0.09, 0.02)), c + V((0, -0.122, -0.03)), c + V((0, -0.128 - S.get('nose', 0), -0.042)), 0.014), 0.012),
                ('+', both(ell(c + V((0.098 * wd, 0.015, -0.008)), (0.012, 0.022, 0.034))), 0.01),
                ('+', cone(c + V((0, 0.02, -0.05)), c + V((0, 0.03, -0.12)), 0.05, 0.05), 0.02),
            ],
            sk,
            0.0034,
        )
    )
    t = tree(h)
    k_, ox, oz = S.get('fk', (1.0, 0.0, 0.0))
    D = lambda n, pts, on, mt, lift=0.003, thick=0.004, step=0.006: decal(
        n, [(x * k_ + ox, (z - c.z) * k_ + c.z + oz) for x, z in pts], on, mt, lift * (1.35 if k_ > 1.15 else 1), thick, step * k_
    )
    if S.get('headf'):
        r_ = t.ray_cast(V((ox, -1.5, c.z - 0.08 * k_ + oz)), V((0, 1, 0)))
        S['mo'] = S.get('mouthat') and c + V(S['mouthat']) or (r_[0] if r_[0] else c + V((0, -0.128, -0.082)))
    if S.get('nofeat'):
        return h
    I = flat('Ink2', INK)
    W = flat('Wt', '#ffffff')
    z = c.z - 0.006
    ir = flat('I' + S['iris'], S['iris'])
    br = flat('B' + S.get('brow', S['hair']), S.get('brow', S['hair']))
    ey = S.get('eyes', 'sharp')
    if S.get('mask'):
        pass
    for s in (-1, 1):
        x = s * 0.041
        q = lambda pts: [(x + s * a, z + b) for a, b in pts]
        if ey == 'holes':
            D('eye', oval(x, z, 0.0185, 0.026, 24), t, I, 0.002, 0.001, 0.004)
            D('gl', oval(x - 0.006, z + 0.01, 0.005, 0.006, 12), t, W, 0.0036, 0.0008, 0.003)
        elif ey == 'goofy':
            r = (0.034, 0.028)[s > 0]
            X = s * 0.037
            D('eye', oval(X, z + 0.012, r + 0.0045, r + 0.0055, 28), t, I, 0.001, 0.001, 0.004)
            D('eye', oval(X, z + 0.012, r, r + 0.001, 28), t, W, 0.0024, 0.001, 0.004)
            D('iris', oval(X - s * 0.008, z + 0.012 + (-0.007 if s > 0 else 0.008), 0.0105, 0.012, 16), t, I, 0.004, 0.0008, 0.003)
            D('gl', oval(X - s * 0.008 - 0.004, z + 0.017 + (-0.007 if s > 0 else 0.008), 0.0035, 0.004, 10), t, W, 0.0052, 0.0006, 0.003)
        elif ey == 'shut':
            D(
                'lid',
                stroke(q([(-0.026, -0.002), (-0.006, -0.012), (0.014, -0.011), (0.034, 0.002)]), [0.003, 0.0075, 0.0075, 0.003]),
                t,
                I,
                0.002,
                0.001,
                0.004,
            )
        else:
            o = {
                'sharp': [(-0.023, -0.004), (-0.012, 0.009), (0.008, 0.015), (0.029, 0.01), (0.02, -0.009), (0.0, -0.014)],
                'round': [
                    (-0.025, -0.004),
                    (-0.014, 0.014),
                    (0.005, 0.021),
                    (0.024, 0.014),
                    (0.03, -0.002),
                    (0.018, -0.017),
                    (-0.004, -0.02),
                    (-0.019, -0.014),
                ],
                'sleepy': [(-0.024, -0.003), (-0.008, 0.006), (0.012, 0.007), (0.03, 0.001), (0.018, -0.011), (-0.004, -0.013)],
            }[ey]
            D('eye', q(o), t, W, 0.001, 0.001, 0.004)
            k = {'sharp': (0.0098, 0.0128, 0.001), 'round': (0.0125, 0.0165, 0), 'sleepy': (0.0092, 0.0095, -0.003)}[ey]
            D('iris', oval(x + 0.001, z + k[2], k[0], k[1], 20), t, ir, 0.0025, 0.001, 0.004)
            D('iris', oval(x + 0.001, z + k[2], k[0] * 0.5, k[1] * 0.52, 14), t, I, 0.0036, 0.0006, 0.003)
            D('gl', oval(x - 0.0035, z + k[2] + 0.005, 0.0034, 0.004, 12), t, W, 0.0048, 0.0008, 0.003)
            l = {
                'sharp': [(-0.026, -0.003), (-0.012, 0.0115), (0.01, 0.0175), (0.036, 0.0155)],
                'round': [(-0.028, -0.003), (-0.015, 0.0165), (0.006, 0.024), (0.034, 0.0125)],
                'sleepy': [(-0.028, -0.002), (-0.008, 0.008), (0.012, 0.009), (0.036, 0.003)],
            }[ey]
            D('lid', stroke(q(l), [0.004, 0.007, 0.0088, 0.003]), t, I, 0.0035, 0.001, 0.004)
        if fem and ey not in ('shut', 'holes', 'goofy'):
            D('lash', stroke(q([(0.026, 0.013), (0.043, 0.026)]), [0.0075, 0.001]), t, I, 0.0035, 0.001, 0.003)
        if S.get('liner'):
            D(
                'paintd',
                stroke(q([(-0.02, -0.018), (0.008, -0.0255), (0.04, -0.006), (0.052, 0.012)]), [0.003, 0.008, 0.007, 0.001]),
                t,
                flat('L' + S['liner'], S['liner']),
                0.0012,
                0.0008,
                0.004,
            )
        if S.get('mark'):
            D('paintd', S['mark'](x, z, s), t, flat('L' + S['markc'], S['markc']), 0.0012, 0.0008, 0.004)
        if S.get('freck'):
            for a, b in ((-0.012, -0.036), (0.004, -0.042), (0.02, -0.035)):
                D('paintd', oval(x + s * a, z + b, 0.0026, 0.0026, 8), t, shd, 0.0012, 0.0006, 0.004)
        up = 0.008 if S.get('sing') else 0
        bw = S.get('bw', 1.0)
        up += 0.02 if ey == 'goofy' else 0
        if bw:
            D(
                'brow',
                stroke(q([(-0.024, 0.024 + up), (0.006, 0.037 + up), (0.042, 0.033 + up * 0.5)]), [0.0105 * bw, 0.0115 * bw, 0.002]),
                t,
                br,
                0.002,
                0.001,
                0.004,
            )
    zm = c.z - 0.076
    m = 'sing' if S.get('sing') else S.get('mouth', 'smirk')
    lip = S.get('lip')
    if m == 'sing':
        if lip:
            D('paintd', oval(0, zm - 0.004, 0.03, 0.028, 24, 2.4), t, flat('L' + lip, lip), 0.001, 0.0008, 0.004)
        D('mouth', oval(0, zm - 0.004, 0.024, 0.022, 24, 2.4), t, flat('Min', '#5b1028'), 0.002, 0.001, 0.004)
        D('ton', oval(0, zm - 0.015, 0.014, 0.008, 16), t, flat('Ton', '#ff6a86'), 0.0034, 0.001, 0.003)
        D('teeth', oval(0, zm + 0.012, 0.017, 0.0045, 16, 3), t, W, 0.0034, 0.001, 0.003)
    elif m == 'grin':
        o = [(-0.034, zm + 0.01), (0, zm + 0.003), (0.034, zm + 0.01), (0.022, zm - 0.012), (0, zm - 0.018), (-0.022, zm - 0.012)]
        D('mouth', o, t, I, 0.0012, 0.001, 0.004)
        D('teeth', [(x * 0.84, zm + (y - zm) * 0.72 + 0.0005) for x, y in o], t, W, 0.0026, 0.001, 0.004)
    elif m == 'buck':
        D('mouth', stroke([(-0.034, zm + 0.006), (0, zm - 0.003), (0.034, zm + 0.01)], [0.003, 0.0055, 0.003]), t, I, 0.0015, 0.001, 0.004)
        D('mouth', [(-0.0165, zm + 0.001), (0.0165, zm + 0.001), (0.0155, zm - 0.0215), (-0.0155, zm - 0.0215)], t, I, 0.002, 0.0008, 0.004)
        [
            D(
                'teeth',
                [(a, zm - 0.0005), (a + 0.0125, zm - 0.0005), (a + 0.012, zm - 0.0185), (a + 0.0005, zm - 0.0185)],
                t,
                W,
                0.0032,
                0.0008,
                0.004,
            )
            for a in (-0.0133, 0.0008)
        ]
    elif m == 'wob':
        D(
            'mouth',
            stroke([(-0.03, zm), (-0.015, zm + 0.008), (0, zm - 0.002), (0.015, zm + 0.008), (0.03, zm)], [0.004, 0.005, 0.005, 0.005, 0.004]),
            t,
            I,
            0.0015,
            0.001,
            0.004,
        )
    elif m == 'none':
        pass
    elif m == 'flat':
        D('mouth', stroke([(-0.022, zm), (0, zm + 0.002), (0.022, zm)], [0.003, 0.0045, 0.003]), t, I, 0.0015, 0.001, 0.004)
    elif m == 'tongue':
        D('mouth', stroke([(-0.028, zm + 0.008), (0, zm - 0.004), (0.028, zm + 0.008)], [0.003, 0.005, 0.003]), t, I, 0.0015, 0.001, 0.004)
        D('ton', oval(0.008, zm - 0.013, 0.0105, 0.013, 16), t, flat('Ton', '#ff6a86'), 0.002, 0.001, 0.003)
    else:
        D(
            'mouth',
            stroke([(-0.024, zm - 0.002), (-0.004, zm - 0.003), (0.026, zm + 0.008), (0.031, zm + 0.014)], [0.002, 0.0045, 0.0045, 0.0025]),
            t,
            I if not lip else flat('L' + lip, lip),
            0.0015,
            0.001,
            0.004,
        )
    if not S.get('beard'):
        D('shade', stroke([(-0.01, zm - 0.021), (0.012, zm - 0.02)], [0.0015, 0.003]), t, shd, 0.0012, 0.0008, 0.003)
    return h


# ------------------------------------------------------------ hair: each made round the head's middle, c
cap = lambda c, k=1.0, z=0: [
    ('+', ell(c + V((0, 0.03, 0.05 + z)), (0.109 * k, 0.121 * k, 0.113 * k))),
    ('-', box(c + V((0, -0.132, -0.055)), (0.086, 0.1, 0.103), 0.03), 0.01),
    ('-', box(c + V((0, -0.02, -0.17)), (0.3, 0.3, 0.1), 0.01), 0.01),
]


def sp(c, L, k=0.012):
    return [('+', spike(c + V(a), c + V(b), c + V(d), r), k) for a, b, d, r in L]


def h_blaze(c, m, S):
    clay(
        'hair',
        [
            *cap(c),
            *sp(
                c,
                [
                    ((-0.05, -0.05, 0.1), (-0.03, -0.14, 0.17), (0.09, -0.2, 0.18), 0.05),
                    ((0.03, -0.06, 0.1), (0.08, -0.12, 0.14), (0.17, -0.13, 0.1), 0.046),
                    ((-0.06, -0.02, 0.1), (-0.05, -0.07, 0.22), (0.05, -0.13, 0.28), 0.052),
                    ((0.02, 0.0, 0.12), (0.06, -0.02, 0.22), (0.18, -0.05, 0.26), 0.052),
                    ((-0.02, 0.07, 0.1), (0.02, 0.08, 0.22), (0.14, 0.07, 0.29), 0.05),
                    ((0.06, 0.05, 0.08), (0.12, 0.05, 0.15), (0.22, 0.04, 0.15), 0.046),
                    ((0.0, 0.12, 0.04), (0.05, 0.17, 0.1), (0.15, 0.2, 0.1), 0.045),
                    ((-0.08, 0.03, 0.05), (-0.12, 0.05, 0.13), (-0.1, 0.03, 0.2), 0.036),
                ],
            ),
            ('+', both(spike(c + V((0.093, -0.03, 0.03)), c + V((0.096, -0.04, -0.03)), c + V((0.09, -0.05, -0.075)), 0.018)), 0.01),
        ],
        m,
        0.004,
    )


def h_nova(c, m, S):
    o = [
        *cap(c, 1.02),
        *sp(
            c,
            [
                ((-0.045, -0.09, 0.1), (0.03, -0.13, 0.07), (0.1, -0.09, 0.0), 0.032),
                ((-0.05, -0.085, 0.1), (-0.09, -0.095, 0.03), (-0.1, -0.07, -0.08), 0.034),
            ],
        ),
    ]
    for a, b, d, e, r in [
        ((0.02, 0.09, 0.17), (0.13, 0.15, 0.24), (0.25, 0.16, 0.1), (0.27, 0.12, -0.22), 0.062),
        ((0.02, 0.1, 0.16), (0.1, 0.18, 0.18), (0.19, 0.18, 0.02), (0.17, 0.16, -0.3), 0.06),
        ((0.03, 0.1, 0.17), (0.16, 0.13, 0.27), (0.31, 0.13, 0.16), (0.38, 0.1, -0.1), 0.05),
    ]:
        o.append(('+', tube([c + V(a), c + V(b), c + V(d), c + V(e)], [r * 0.7, r * 1.1, r, 0.004]), 0.03))
    clay('hair', o, m, 0.0045)
    clay(
        'band',
        [('+', ring(c + V((0.055, 0.1, 0.19)), 0.042, 0.017, V((0.7, 0.3, 0.5)).to_track_quat('Z', 'Y').to_matrix().to_4x4()))],
        T(S['acc'], 0),
        0.004,
    )


def h_bob(c, m, S):
    clay(
        'hair',
        [
            *cap(c, 1.03),
            *[
                ('+', spike(c + V((s * 0.085, -0.04, 0.05)), c + V((s * 0.12, -0.06, -0.05)), c + V((s * 0.085, -0.1, -0.13)), 0.038), 0.012)
                for s in (-1, 1)
            ],
            *[
                ('+', spike(c + V((s * 0.07, 0.06, 0.02)), c + V((s * 0.1, 0.08, -0.06)), c + V((s * 0.07, 0.09, -0.13)), 0.05), 0.012)
                for s in (-1, 0, 1)
            ],
            *[
                (
                    '+',
                    spike(
                        c + V((-0.055 + i * 0.036, -0.085, 0.08)),
                        c + V((-0.05 + i * 0.036, -0.124, 0.05)),
                        c + V((-0.07 + i * 0.036, -0.124, 0.012)),
                        0.027,
                    ),
                    0.006,
                )
                for i in range(4)
            ],
        ],
        m,
        0.004,
    )


def h_curl(c, m, S):
    clay(
        'hair',
        [
            *cap(c),
            *sp(
                c,
                [
                    ((-0.06, -0.07, 0.09), (-0.1, -0.13, 0.1), (-0.12, -0.14, 0.04), 0.045),
                    ((0, -0.08, 0.1), (-0.02, -0.14, 0.11), (-0.05, -0.15, 0.05), 0.045),
                    ((0.06, -0.06, 0.09), (0.05, -0.13, 0.12), (0.02, -0.15, 0.06), 0.045),
                    ((-0.03, 0, 0.13), (-0.07, -0.03, 0.19), (-0.15, -0.05, 0.17), 0.05),
                    ((0.04, 0.0, 0.13), (0.06, -0.03, 0.2), (0.0, -0.07, 0.24), 0.05),
                    ((0.08, 0.04, 0.08), (0.14, 0.03, 0.12), (0.17, 0.02, 0.07), 0.045),
                    ((0, 0.1, 0.08), (0.02, 0.15, 0.15), (0.09, 0.17, 0.16), 0.05),
                ],
            ),
        ],
        m,
        0.004,
    )


def h_mohawk(c, m, S):
    clay(
        'hair',
        sp(
            c,
            [
                (
                    (0, -0.07 + i * 0.045, 0.1 - abs(i - 2) * 0.012),
                    (0.0, -0.1 + i * 0.055, 0.19 - abs(i - 2) * 0.014),
                    (0.02, -0.12 + i * 0.075, 0.3 - abs(i - 1.6) * 0.035),
                    0.036,
                )
                for i in range(5)
            ],
            0.01,
        ),
        m,
        0.004,
    )


def h_long(c, m, S):
    o = [
        *cap(c, 1.02),
        *sp(
            c,
            [
                ((0.03, -0.07, 0.12), (-0.06, -0.13, 0.08), (-0.115, -0.09, -0.03), 0.045),
                ((0.03, -0.07, 0.12), (0.09, -0.1, 0.07), (0.11, -0.05, -0.02), 0.034),
            ],
        ),
    ]
    for s in (-1, 1):
        o += [
            (
                '+',
                tube(
                    [
                        c + V((s * 0.085, 0.01, 0.04)),
                        c + V((s * 0.13, 0.01, -0.1)),
                        c + V((s * 0.14, -0.0, -0.25)),
                        c + V((s * 0.1, -0.03, -0.4 if s < 0 else -0.3)),
                    ],
                    [0.05, 0.05, 0.045, 0.006],
                ),
                0.02,
            )
        ]
    o.append(('+', tube([c + V((0, 0.09, 0.05)), c + V((0, 0.13, -0.12)), c + V((0.0, 0.12, -0.38))], [0.1, 0.1, 0.03]), 0.03))
    clay('hair', o, m, 0.0046)


def h_twin(c, m, S):
    o = [
        *cap(c, 1.02),
        *[
            (
                '+',
                spike(
                    c + V((-0.06 + i * 0.03, -0.085, 0.085)),
                    c + V((-0.062 + i * 0.031, -0.126, 0.05)),
                    c + V((-0.06 + i * 0.03, -0.124, 0.014 + 0.008 * (i % 2))),
                    0.024,
                ),
                0.006,
            )
            for i in range(5)
        ],
        *[
            ('+', spike(c + V((s * 0.09, -0.05, 0.04)), c + V((s * 0.108, -0.07, -0.04)), c + V((s * 0.1, -0.08, -0.12)), 0.02), 0.01)
            for s in (-1, 1)
        ],
    ]
    for s in (-1, 1):
        o += [
            (
                '+',
                tube(
                    [c + V((s * 0.1, 0.03, 0.12)), c + V((s * 0.2, 0.04, 0.13)), c + V((s * 0.27, 0.03, -0.05)), c + V((s * 0.24, 0.0, -0.3))],
                    [0.035, 0.062, 0.066, 0.005],
                ),
                0.012,
            ),
            ('+', tube([c + V((s * 0.16, 0.05, 0.13)), c + V((s * 0.3, 0.05, 0.06)), c + V((s * 0.35, 0.03, -0.16))], [0.045, 0.05, 0.004]), 0.02),
        ]
    clay('hair', o, m, 0.0046)
    clay(
        'band',
        [('+', ring(c + V((s * 0.125, 0.035, 0.13)), 0.034, 0.016, V((s, 0.1, 0.1)).to_track_quat('Z', 'Y').to_matrix().to_4x4())) for s in (-1, 1)],
        T(S['acc'], 0),
        0.004,
    )


def h_shag(c, m, S):
    clay(
        'hair',
        [
            *cap(c, 1.06),
            *sp(
                c,
                [
                    ((x * 0.09, -0.05, 0.09), (x * 0.115, -0.125, 0.05), (x * 0.1 - 0.012, -0.135, -0.004 + 0.012 * (i % 2)), 0.036)
                    for i, x in enumerate((-0.8, -0.4, 0, 0.4, 0.8))
                ],
                0.008,
            ),
            *sp(c, [((s * 0.08, 0.0, 0.06), (s * 0.14, -0.01, -0.02), (s * 0.15, -0.03, -0.13), 0.045) for s in (-1, 1)]),
            *sp(c, [((s * 0.06, 0.07, 0.02), (s * 0.11, 0.1, -0.08), (s * 0.12, 0.09, -0.19), 0.055) for s in (-1, 0, 1)]),
            *sp(
                c,
                [
                    ((-0.03, 0.02, 0.12), (-0.1, 0.0, 0.15), (-0.17, -0.01, 0.08), 0.05),
                    ((0.03, 0.02, 0.12), (0.1, 0.02, 0.15), (0.17, 0.0, 0.07), 0.05),
                    ((0, -0.02, 0.13), (0.03, -0.09, 0.15), (0.09, -0.13, 0.1), 0.045),
                ],
            ),
        ],
        m,
        0.0044,
    )


def h_afro(c, m, S):
    import random

    R = random.Random(3)
    o = [('+', ell(c + V((0, 0.05, 0.09)), (0.17, 0.165, 0.155))), ('-', box(c + V((0, -0.16, -0.07)), (0.088, 0.12, 0.12), 0.035), 0.012)]
    for i in range(46):
        a = R.uniform(0, TAU)
        t = R.uniform(0, 1.75)
        d = V((math.sin(t) * math.cos(a) * 0.17, math.sin(t) * math.sin(a) * 0.165 + 0.05, math.cos(t) * 0.155 + 0.09))
        if d.y < -0.07 and d.z < 0.09:
            continue
        o.append(('+', ell(c + d, R.uniform(0.03, 0.045)), 0.01))
    clay('hair', o, m, 0.0046)


def h_fringe(c, m, S):
    clay(
        'hair',
        [
            *cap(c, 1.03),
            *[
                (
                    '+',
                    spike(
                        c + V((-0.07 + i * 0.028, -0.08, 0.085)),
                        c + V((-0.072 + i * 0.029, -0.127, 0.055)),
                        c + V((-0.07 + i * 0.028, -0.127, 0.02)),
                        0.022,
                    ),
                    0.004,
                )
                for i in range(6)
            ],
            *[
                (
                    '+',
                    tube([c + V((s * 0.09, 0.0, 0.04)), c + V((s * 0.12, -0.02, -0.08)), c + V((s * 0.115, -0.035, -0.2))], [0.045, 0.042, 0.016]),
                    0.014,
                )
                for s in (-1, 1)
            ],
            ('+', tube([c + V((0, 0.09, 0.04)), c + V((0, 0.12, -0.1)), c + V((0, 0.11, -0.22))], [0.1, 0.1, 0.06]), 0.03),
        ],
        m,
        0.0044,
    )


def h_old(c, m, S):
    clay(
        'hair',
        [
            *cap(c, 1.02),
            *[
                (
                    '+',
                    tube(
                        [
                            c + V((s * 0.08, 0.0, 0.05)),
                            c + V((s * 0.125, 0.01, -0.07)),
                            c + V((s * 0.13, -0.01, -0.2)),
                            c + V((s * 0.15, -0.04, -0.29)),
                        ],
                        [0.045, 0.045, 0.036, 0.004],
                    ),
                    0.014,
                )
                for s in (-1, 1)
            ],
            ('+', tube([c + V((0, 0.09, 0.04)), c + V((0, 0.13, -0.1)), c + V((0, 0.11, -0.3))], [0.1, 0.09, 0.02]), 0.03),
        ],
        m,
        0.0044,
    )


def h_none(c, m, S):
    pass


def h_scarf(c, m, S):
    clay(
        'hair',
        [
            ('+', ell(c + V((0, 0.03, 0.04)), (0.118, 0.13, 0.124))),
            ('+', cone(c + V((0, 0.0, -0.07)), c + V((0, 0.01, -0.15)), 0.088, 0.085), 0.05),
            ('-', ell(c + V((0, -0.115, -0.018)), (0.079, 0.085, 0.104)), 0.006),
            (
                '+',
                tube(
                    [c + V((-0.09, -0.03, -0.1)), c + V((0, -0.095, -0.155)), c + V((0.09, -0.05, -0.13)), c + V((0.13, 0.03, -0.05))],
                    [0.03, 0.036, 0.032, 0.02],
                ),
                0.012,
            ),
            ('+', tube([c + V((0.06, -0.07, -0.14)), c + V((0.075, -0.11, -0.24)), c + V((0.06, -0.115, -0.33))], [0.03, 0.034, 0.01]), 0.014),
        ],
        m,
        0.0044,
    )


# ------------------------------------------------------------ things worn on the head
def a_phones(c, S, ears=False):
    m = T(S['acc'], 0)
    clay('phones', [('+', both(cone(c + V((0.108, 0.015, -0.005)), c + V((0.138, 0.015, -0.005)), 0.043)))], m, 0.004)
    clay('phoneIn', [('+', both(cone(c + V((0.146, 0.015, -0.005)), c + V((0.151, 0.015, -0.005)), 0.024)))], T('#2a2438', 0), 0.0035)
    clay(
        'phoneB',
        [('+', ring(c + V((0, 0.015, 0.03)), 0.134, 0.0125, M.Rotation(1.5708, 4, 'X'))), ('-', box(c + V((0, 0, -0.13)), (0.3, 0.3, 0.13), 0.01))],
        T('#2a2438', 0),
        0.004,
    )
    if ears:
        clay('ears', [('+', both(cone(c + V((0.072, 0.01, 0.145)), c + V((0.098, 0.005, 0.232)), 0.043, 0.006)))], m, 0.004)


def a_beanie(c, S):
    clay(
        'beanie',
        [
            ('+', ell(c + V((0, 0.04, 0.085)), (0.12, 0.132, 0.107))),
            ('&', box(c + V((0, 0, 0.17)), (0.3, 0.3, 0.1), 0.01)),
            ('+', ring(c + V((0, 0.03, 0.075)), 0.11, 0.019, M.Rotation(-0.12, 4, 'X'), (1.04, 1.12, 1.3)), 0.004),
        ],
        T(S['acc']),
        0.004,
    )


def a_shades(c, S):
    I = flat('Lens', '#1a1230')
    h = clay(
        'lens',
        [
            ('+', both(ell(c + V((0.043, -0.108, -0.004)), (0.035, 0.016, 0.026)))),
            ('+', cone(c + V((-0.02, -0.122, 0.006)), c + V((0.02, -0.122, 0.006)), 0.005)),
            ('+', both(cone(c + V((0.074, -0.1, 0.004)), c + V((0.104, 0.0, 0.004)), 0.005))),
        ],
        toon('LensT', S['acc'], hexs([x * 0.5 for x in rgb(S['acc'])]), 0.0),
        0.0032,
    )
    t = tree(h)
    for s in (-1, 1):
        decal(
            'gl',
            stroke([(c.x + s * 0.043 - 0.012, c.z - 0.012), (c.x + s * 0.043 + 0.008, c.z + 0.014)], [0.005, 0.005]),
            t,
            flat('Wt', '#ffffff'),
            0.001,
            0.0006,
            0.004,
        )


def a_glasses(c, S):
    clay(
        'specs',
        [
            ('+', both(ring(c + V((0.043, -0.118, -0.004)), 0.03, 0.0042, M.Rotation(1.5708 - 0.12, 4, 'X')))),
            ('+', cone(c + V((-0.014, -0.124, 0)), c + V((0.014, -0.124, 0)), 0.004)),
            ('+', both(cone(c + V((0.073, -0.106, 0.002)), c + V((0.102, 0.0, 0.004)), 0.004))),
        ],
        T(S['acc'], 0),
        0.0028,
    )


def a_bandana(c, S):
    clay(
        'bandana',
        [
            ('+', ring(c + V((0, 0.022, 0.07)), 0.1, 0.023, M.Rotation(-0.13, 4, 'X'), (1.04, 1.18, 1.15))),
            ('+', spike(c + V((0.1, 0.05, 0.05)), c + V((0.17, 0.06, 0.01)), c + V((0.2, 0.05, -0.09)), 0.022), 0.01),
            ('+', spike(c + V((0.1, 0.05, 0.05)), c + V((0.15, 0.09, -0.02)), c + V((0.15, 0.09, -0.12)), 0.02), 0.01),
        ],
        T(S['acc'], 0.12),
        0.004,
    )


def a_cap(c, S):
    clay(
        'cap',
        [
            ('+', ell(c + V((0, 0.035, 0.07)), (0.121, 0.133, 0.115))),
            ('&', box(c + V((0, 0, 0.165)), (0.3, 0.3, 0.1), 0.008)),
            ('+', ell(c + V((0, 0.17, 0.075)), (0.085, 0.09, 0.012)), 0.01),
        ],
        T(S['acc']),
        0.004,
    )


def a_beard(c, S):
    m = T(S['hair'], 0)
    clay(
        'beard',
        [
            (
                '+',
                tube(
                    [
                        c + V((-0.09, -0.015, -0.03)),
                        c + V((-0.066, -0.07, -0.1)),
                        c + V((0, -0.095, -0.135)),
                        c + V((0.066, -0.07, -0.1)),
                        c + V((0.09, -0.015, -0.03)),
                    ],
                    [0.016, 0.034, 0.045, 0.034, 0.016],
                ),
            ),
            ('+', spike(c + V((0, -0.09, -0.13)), c + V((0, -0.1, -0.19)), c + V((0.01, -0.1, -0.26)), 0.045), 0.02),
            ('+', both(spike(c + V((0.0, -0.122, -0.057)), c + V((0.034, -0.115, -0.064)), c + V((0.06, -0.09, -0.1)), 0.0135)), 0.008),
            ('-', ell(c + V((0, -0.13, -0.079)), (0.024 if not S.get('sing') else 0.03, 0.05, 0.01 if not S.get('sing') else 0.026)), 0.004),
        ],
        m,
        0.0034,
    )


def a_tache(c, S):
    clay(
        'beard',
        [
            (
                '+',
                both(
                    tube(
                        [
                            c + V((0.002, -0.126, -0.056)),
                            c + V((0.034, -0.115, -0.064)),
                            c + V((0.056, -0.092, -0.1)),
                            c + V((0.056, -0.085, -0.135)),
                        ],
                        [0.012, 0.0145, 0.011, 0.004],
                    )
                ),
            )
        ],
        T(S['hair'], 0),
        0.003,
    )


def a_rings(c, S):
    clay(
        'earr',
        [('+', both(ring(c + V((0.106, 0.012, -0.06)), 0.02, 0.0042, M.Rotation(1.2, 4, 'Z') @ M.Rotation(1.57, 4, 'X'))))],
        T('#ffc93c', 0),
        0.0028,
    )


def a_patch(c, S):
    clay(
        'patch',
        [
            ('+', ell(c + V((-0.043, -0.108, -0.006)), (0.034, 0.016, 0.03))),
            ('+', tube([c + V((-0.07, -0.09, 0.02)), c + V((0.0, -0.112, 0.075)), c + V((0.09, -0.03, 0.1))], [0.005, 0.005, 0.005])),
        ],
        T('#221c30', 0),
        0.003,
    )


def a_visor(c, S):
    clay(
        'visor',
        [
            (
                '+',
                tube(
                    [c + V((x * 0.108, -0.02 - 0.1 * math.sqrt(max(0, 1 - x * x)), 0.002)) for x in (-1, -0.85, -0.6, -0.3, 0, 0.3, 0.6, 0.85, 1)],
                    [0.02] * 9,
                ),
            ),
        ],
        T(S['acc'], 0),
        0.0034,
    )


# ------------------------------------------------------------ bodies and clothes
def cyl(a, b, ra, rb, e=0.008):
    a = np.array(a, float)
    b = np.array(b, float)
    L = np.linalg.norm(b - a)
    u = (b - a) / L

    def f(p):
        q = p - a
        h = q @ u
        r = np.linalg.norm(q - h[..., None] * u, axis=-1) - (ra + (rb - ra) * np.clip(h / L, 0, 1)) + e
        k = np.abs(h - L / 2) - L / 2 + e
        w = np.stack([r, k], -1)
        return np.linalg.norm(np.maximum(w, 0), axis=-1) + np.minimum(w.max(-1), 0) - e

    m = max(ra, rb)
    return f, np.minimum(a, b) - m, np.maximum(a, b) + m


def loft(rs):
    """An oval trunk through (middle, half width, half depth)."""
    z = [r[0].z for r in rs]
    g = lambda i: [r[1] if i == 0 else r[2] if i == 1 else r[0].x if i == 2 else r[0].y for r in rs]

    def f(p):
        h = p[..., 2]
        w, d, x, y = (np.interp(h, z, g(i)) for i in range(4))
        a = (p[..., 0] - x) / w
        c_ = (p[..., 1] - y) / d
        q = (np.sqrt(a * a + c_ * c_) - 1) * np.minimum(w, d)
        return np.maximum(q, np.maximum(z[0] - h, h - z[-1]))

    return (
        f,
        np.array([min(r[0].x - r[1] for r in rs), min(r[0].y - r[2] for r in rs), z[0]]),
        np.array([max(r[0].x + r[1] for r in rs), max(r[0].y + r[2] for r in rs), z[-1]]),
    )


def boot(x, y, turn, up, sole, acc, big=1.0, high=0.2):
    R = M.Rotation(turn, 4, 'Z')
    b = big
    p = lambda a, c, d: tuple(V((x, y, 0)) + R @ V((a * b, c * b, d * b)))
    clay(
        'shoe',
        [
            ('+', ell(p(0, -0.105, 0.07), (0.059 * b, 0.085 * b, 0.052 * b), R)),
            ('+', ell(p(0, 0.02, 0.08), (0.05 * b, 0.075 * b, 0.06 * b), R), 0.05),
            ('+', cone(p(0, -0.02, 0.1), p(0, -0.09, 0.08), 0.05 * b, 0.045 * b), 0.04),
            ('+', cone(p(0, 0.025, 0.1), p(0, 0.03, high), 0.052 * b, 0.057 * b), 0.03),
            ('&', box(p(0, 0, high), (0.3, 0.3, (high - 0.022) * b), 0.006)),
        ],
        up,
        0.0045,
    )
    clay('sole', [('+', footbed(p, -0.13, 0.045, 0.062 * b, 0.056 * b, 0.022 * b, 0.022 * b))], sole, 0.0045)
    clay(
        'tongue',
        [
            ('+', cone(p(-0.022, -0.06, 0.128), p(0.022, -0.06, 0.128), 0.014 * b)),
            ('+', cone(p(-0.02, -0.085, 0.112), p(0.02, -0.085, 0.112), 0.011 * b), 0.0),
        ],
        acc,
        0.004,
    )


def build(S, role, inked=True):
    """
    One character with one part's instrument, in the pose they play in: joints first, then hands,
    clothes and head over them. Gives the collection and where the joints ended up.
    """
    S = dict(S)
    S['sing'] = role == 'vocals'
    person(S['id'] + '_' + role)
    coll = here()
    sit = role == 'drums'
    b = S.get('bulk', 1.0)
    sw = 0.168 * (0.55 + 0.45 * b) * S.get('sh', 1.0)
    sk, sh = skin(S['skin'])
    w = S.get('waist', 1.0)
    gl = T(S['glove']) if S.get('glove') else sk
    lean_ = -0.02
    H = V((0, 0.07, 0.655)) if sit else V((0, 0, 0.94))
    up = lambda y, z, x=0: H + V((x, y, z))
    R = lambda s: up(0.012, 0.462, s * sw)
    c = up(-0.02, 0.728)
    in_ = 0.8 if S['top'] in ('hoodie', 'sweater') else 1.0
    body = clay(
        'chest',
        [
            ('+', box(up(0.012, 0.33 - 0.03 * (in_ < 1)), (0.135 * b * S.get('sh', 1.0) * in_, 0.088 * b * in_, 0.155 * in_), 0.07, None, -0.12)),
            ('+', tube([up(0, 0.02), up(0, 0.16)], [0.07 * w, 0.066 * w]), 0.05),
            ('+', cone(up(0.02, 0.46), up(0.012, 0.58), 0.056 * b**0.5, 0.054 * b**0.5), 0.03),
        ],
        sk,
        0.007,
    )
    bt = tree(body)

    def out(p, d=0.0):
        co, n, _, dist = bt.find_nearest(V(p))
        return co + n * d

    # ---- the instrument, and where the hands go
    A = {}
    if role in ('lead', 'bass'):
        bass = role == 'bass'
        kind = S['bass' if bass else 'guitar']
        col = S['inst']
        B0 = (
            M.Translation((-0.055, -0.205 - 0.05 * (b - 1) - 0.12 * max(0, b - 1.33) - S.get('belly', 0), 1.005 + 0.0 * b))
            if not bass
            else M.Translation((-0.085, -0.205 - 0.05 * (b - 1) - 0.12 * max(0, b - 1.33) - S.get('belly', 0), 0.985))
        )
        x = V((0.86, -0.13, 0.40 if not bass else 0.46)).normalized()
        f = V((-0.03, -1, 0.12))
        z = (f - x * f.dot(x)).normalized()
        y = z.cross(x)
        B = B0 @ M((x, y, z)).transposed().to_4x4()
        axe(B, kind, bass, col, S.get('trim', DK))
        fx = 0.425 if not bass else 0.5
        A['l'] = fretting(B, fx, gl, S.get('hand', 1.12), bass)
        A['r'] = picking(B, gl, S.get('hand', 1.12), bass)
        poles = dict(l=V((0.75, 0.35, -0.9)), r=V((-0.9, 0.75, -0.35)))
    elif role == 'vocals':
        A['mic'] = 1
        poles = dict(l=S.get('pl', V((0.9, 0.3, -0.5))), r=V((-0.8, 0.1, -1)))
    else:
        drums(S['inst'], S.get('logo', IV))
        poles = dict(l=V((0.9, 0.5, -0.5)), r=V((-0.9, 0.5, -0.6)))
    # ---- the head, turned to what it is doing
    S['up'] = up
    n0 = set(here().objects)
    face2(c, S)
    hm = T(S['hair'], 0) if S['hairdo'] is not h_scarf else T(S['hair'])
    S['hairdo'](c, hm, S)
    for a in S.get('wear', ()):
        a(c, S)
    yaw, pit, rol = {'lead': (0.2, 0.1, 0.05), 'bass': (0.12, 0.13, -0.07), 'vocals': (-0.1, -0.1, 0.09), 'drums': (-0.12, 0.05, -0.06)}[role]
    yaw += S.get('yaw', 0)
    pv = c + V((0, 0.03, -0.13))
    Mh = (
        M.Translation(pv)
        @ M.Rotation(yaw, 4, 'Z')
        @ M.Rotation(pit, 4, 'X')
        @ M.Rotation(rol, 4, 'Y')
        @ M.Scale(S.get('hs', 1.0), 4)
        @ M.Translation(-pv)
    )
    for o in here().objects:
        if o not in n0:
            o.matrix_world = Mh @ o.matrix_world
            o['head'] = 1
            if o.name.split('.')[0] != 'head':
                o.visible_shadow = False
    if role == 'vocals':
        mo = Mh @ S.get('mo', c + V((0, -0.128, -0.082)))
        fw = (Mh.to_3x3() @ V((0, -1, 0))).normalized()
        tip = mo + fw * 0.024
        d = (V((0.42, 0.62, 0.75))).normalized()
        hd = tip - d * 0.158 + V((0, -0.006, 0))
        mike(hd, d)
        A['r'] = holding(hd, d, V((-0.75, 0.05, -0.5)), gl, S.get('hand', 1.12), -1)
        g = S.get('pose', 'horns')
        q = {
            'horns': ((0.37, -0.1, 0.93), (0.15, -0.05, 1), (0, -1, 0.1)),
            'open': ((0.55, -0.22, 0.52), (0.8, -0.35, 0.45), (0, -0.5, 0.9)),
            'point': ((0.5, -0.3, 0.72), (0.72, -0.45, 0.55), (0.3, -0.5, -0.6)),
            'two': ((0.33, -0.2, 0.86), (0.1, -0.1, 1), (0, -1, 0.1)),
        }[g]
        A['l'] = gesture(up(q[0][1], q[0][2], q[0][0]), q[1], q[2], -1, gl, g, S.get('hand', 1.12))
    if role == 'drums':
        tl = KIT['snare'] + V((0.02, 0.03, 0.012))
        tr = KIT['ride'] + V((0.1, 0.1, 0.035))
        hl = V((0.26, -0.2, 0.93))
        hr = V((-0.42, -0.16, 1.15)) if S.get('hit') else V((-0.4, -0.1, 1.42))
        dl = (tl - hl).normalized()
        hl = tl - dl * 0.3
        dr = (tr - hr).normalized() if S.get('hit') else V((0.35, -0.35, 0.85)).normalized()
        hr = tr - dr * 0.3 if S.get('hit') else hr
        beat(hl, dl)
        beat(hr, dr)
        A['l'] = holding(hl, dl, V((0.55, 0.65, -0.2)), gl, S.get('hand', 1.12), 1, 0.0095)
        A['r'] = holding(hr, dr, V((-0.45, 0.55, -0.5)), gl, S.get('hand', 1.12), -1, 0.0095)
    # ---- arms
    E = {}
    W = {}
    for s, k in ((1, 'l'), (-1, 'r')):
        E[k], W[k] = ik(R(s), A[k], 0.29, 0.262, poles[k])
    ar = S.get('arm', 1.0)
    clay(
        'arms',
        [
            o
            for s, k in ((1, 'l'), (-1, 'r'))
            for o in (
                ('+', tube([R(s), E[k], W[k]], [0.05 * ar, 0.044 * ar, 0.0315 * ar])),
                *(
                    [
                        ('+', ell(R(s).lerp(E[k], 0.5) + V((0, -0.012, 0.012)), (0.062 * ar**0.5 * S['biceps'],) * 3), 0.05),
                        ('+', ell(E[k].lerp(W[k], 0.3), (0.052 * ar**0.5 * S['biceps'],) * 3), 0.05),
                    ]
                    if S.get('biceps')
                    else []
                ),
            )
        ],
        sk,
        0.0052,
    ) if S['top'] not in ('hoodie', 'jacket', 'coat', 'sweater', 'suit') else None
    # ---- legs
    st = S.get('stance', 0)
    F = {}
    if sit:
        F = dict(l=V((0.32, -0.36, 0.1)), r=V((-0.1, -0.36, 0.1)))
        kp = dict(l=V((0.5, -1, 0.6)), r=V((-0.45, -1, 0.6)))
    else:
        F = {
            0: dict(l=V((0.25, 0.03, 0.1)), r=V((-0.2, 0.03, 0.1))),
            1: dict(l=V((0.17, -0.1, 0.1)), r=V((-0.16, 0.1, 0.1))),
            2: dict(l=V((0.3, 0.05, 0.1)), r=V((-0.12, 0.0, 0.1))),
        }[st]
        kp = dict(l=V((0.35, -1, 0)), r=V((-0.35, -1, 0)))
    lg_ = S.get('leg', 1.0) if not sit else 1.0
    dz = 0.86 * (1 - lg_)
    F = {k: v + V((0, 0, dz)) for k, v in F.items()}
    Kn = {}
    for s, k in ((1, 'l'), (-1, 'r')):
        Kn[k], F[k] = ik(up(0, -0.03, s * 0.078 * b**0.5), F[k], 0.435 * lg_, 0.425 * lg_, kp[k])
    yw = dict(l=0.38, r=-0.38) if not sit else dict(l=0.12, r=-0.05)
    pc = T(S['legc'])
    bo = S['legs']
    hip = [('+', box(up(0, -0.01), (0.124 * b * w, 0.1 * b, 0.075), 0.05))]
    sd = ((1, 'l'), (-1, 'r'))
    th = S.get('thigh', 1.0) * b**0.6
    hp = lambda s: up(0, -0.045, s * 0.075 * b**0.5)
    if bo == 'skinny':
        clay('pants', hip + [('+', tube([hp(s), Kn[k], F[k] + V((0, 0, 0.0))], [0.09 * th, 0.062 * th, 0.047]), 0.03) for s, k in sd], pc, 0.0056)
    elif bo == 'flare':
        clay(
            'pants',
            hip
            + [('+', tube([hp(s), Kn[k], F[k] + V((0, 0, 0.0))], [0.089 * th, 0.066 * th, 0.1]), 0.03) for s, k in sd]
            + [('&', box((0, -0.1, 0.6), (0.8, 0.8, 0.545), 0.008))],
            pc,
            0.0056,
        )
    elif bo == 'baggy':
        clay(
            'pants',
            hip
            + [('+', tube([hp(s), Kn[k], F[k] + V((0, 0, 0.02))], [0.1 * th, 0.094 * th, 0.084]), 0.03) for s, k in sd]
            + [('+', cone(F[k] + V((0, 0, 0.05)), F[k] + V((0, -0.01, 0.03)), 0.092, 0.084), 0.012) for s, k in sd],
            pc,
            0.0056,
        )
    elif bo in ('shorts', 'skirt'):
        lg = T(S['tight']) if S.get('tight') else sk
        clay('bare', [('+', tube([hp(s), Kn[k], F[k]], [0.08 * th, 0.057 * th, 0.043])) for s, k in sd], lg, 0.0052)
        if bo == 'shorts':
            clay(
                'pants',
                hip
                + [('+', tube([hp(s), hp(s).lerp(Kn[k], 0.7)], [0.1 * th, 0.108 * th]), 0.03) for s, k in sd]
                + [('-', cone(hp(s).lerp(Kn[k], 0.98), hp(s).lerp(Kn[k], 1.3), 0.12 * th), 0.006) for s, k in sd],
                pc,
                0.0056,
            )
        elif not sit:
            clay(
                'pants',
                [
                    ('+', cone(up(0, 0.08), up(0, -0.2), 0.135 * w * b, 0.235 * b)),
                    ('&', box(up(0, -0.05), (0.5, 0.5, 0.125), 0.01)),
                    ('-', ell(up(0, -0.24), (0.19 * b, 0.17 * b, 0.09)), 0.01),
                ]
                + [
                    ('-', cone(up(math.sin(a) * 0.1, 0.05, math.cos(a) * 0.1), up(math.sin(a) * 0.25, -0.24, math.cos(a) * 0.25), 0.002, 0.016), 0.02)
                    for a in [TAU * i / 14 for i in range(14)]
                ],
                pc,
                0.0056,
            )
        else:
            clay(
                'pants',
                [('+', ell(up(-0.0, -0.0), (0.17 * b, 0.15, 0.1)))]
                + [('+', cone(hp(s), hp(s).lerp(Kn[k], 0.55), 0.1 * th, 0.105 * th), 0.08) for s, k in sd],
                pc,
                0.0056,
            )
    if S.get('socks'):
        clay(
            'socks',
            [('+', cone(F[k].lerp(Kn[k], 0.02), F[k].lerp(Kn[k], S.get('sockh', 0.5)), 0.05, 0.061 * th)) for s, k in sd],
            T(S['socks'], 0.1),
            0.005,
        )
    if S.get('belt') and S['top'] != 'coat':
        clay('belt', [('+', ring(up(0, 0.055), 0.1 * w, 0.0175, None, (1.2 * b**0.5, 0.9 * b, 1.2)))], T(S['belt'], 0), 0.0045)
    for s, k in sd:
        boot(F[k].x, F[k].y, yw[k], T(S['shoe']), T(S['sole'], 0), T(S.get('lace', S['sole']), 0), S.get('shoeb', 1.08), S.get('shoeh', 0.2))
    for o in here().objects:
        if o.name.split('.')[0] in ('shoe', 'sole', 'tongue'):
            o.location.z += dz
    # ---- the top
    tc = T(S['topc'])
    top = S['top']
    sl = lambda k, s, r1, r2, t: tube([R(s), E[k], E[k].lerp(W[k], t)], [r1, (r1 + r2) / 2, r2])
    chest = lambda g, lo=0.14: [
        ('+', box(up(0.012, 0.3 + lo * 0.0), (0.142 * b * S.get('sh', 1.0) + g, 0.094 * b + g, 0.17 + (0.14 - lo) * 0.5), 0.065, None, -0.12)),
        ('+', both(ell(R(1), (0.066 + g, 0.068 + g, 0.06 + g))), 0.03),
    ]
    drop = lambda z0, r: ('+', loft([(up(0, z0), r * 1.1 * b * w, r * 0.86 * b), (up(0.004, 0.2), r * b * w, r * 0.82 * b)]), 0.05)
    hands = lambda c_, r=0.05, a=0.0, z=0.16: clay(
        'cuffs', [('+', cyl(W[k].lerp(E[k], a - 0.02), W[k].lerp(E[k], z), r * 0.98, r * 1.06)) for s, k in sd], T(c_, 0.1), 0.0045
    )
    inner = S.get('tee', '#ffffff')

    def hem(o, z):
        return o + [('-', box(up(0, z - 0.3), (0.6, 0.6, 0.3), 0.005), 0.008)]

    neckcut = ('-', ell(up(-0.05, 0.56 if not S.get('turtle') else 2.0), (0.075, 0.1, 0.075)), 0.012)
    if top in ('jacket', 'vest', 'suit', 'coat'):
        clay(
            'tee',
            hem(
                [
                    *chest(0.0),
                    drop(0.03, 0.1),
                    neckcut,
                    *([('-', ell(R(s) + V((s * 0.05, 0, 0)), (0.085, 0.12, 0.13)), 0.012) for s in (-1, 1)] if top == 'vest' else []),
                ],
                0.03,
            ),
            T(inner),
            0.0056,
        )
        g = 0.016
        lo = {'jacket': 0.1, 'vest': 0.07, 'suit': -0.03, 'coat': -0.02}[top]
        o = [*chest(g), drop(lo + 0.02, 0.116 + (0.02 if top == 'suit' else 0))]
        if top != 'vest':
            o += [('+', sl(k, s, 0.071 * b**0.4, 0.05 if top != 'coat' else 0.055, 0.86), 0.02) for s, k in sd]
        else:
            o += [('-', ell(R(s) + V((s * 0.055, 0, -0.01)), (0.05, 0.09, 0.085)), 0.012) for s in (-1, 1)]
        o = hem(o, lo)
        o.append(('-', box(up(-0.13, 0.24), (0.052 * S.get('open', 1.0), 0.13, 0.4), 0.01, None, -0.5), 0.008))
        clay('jacket', o, tc, 0.0052)
        if top == 'coat' and not sit:
            clay(
                'tail',
                [
                    ('+', tube([up(0.03, 0.02), up(0.09, -0.3), up(0.12, -0.56)], [0.13 * b, 0.17 * b, 0.2 * b])),
                    ('-', box(up(-0.18, -0.3), (0.1, 0.24, 0.5), 0.02, None, 0.0), 0.01),
                    ('-', ell(up(-0.12, -0.45), (0.17, 0.2, 0.4)), 0.02),
                    ('&', box(up(0.1, -0.27), (0.5, 0.5, 0.32), 0.01)),
                ],
                tc,
                0.006,
            )
        if top != 'vest':
            clay(
                'collar',
                [
                    (
                        '+',
                        both(
                            box(
                                up(-0.045, 0.535, 0.082),
                                (0.02, 0.06, 0.05 if top != 'suit' else 0.03),
                                0.012,
                                M.Rotation(0.35, 4, 'Y') @ M.Rotation(-0.35, 4, 'Z'),
                            )
                        ),
                    )
                ],
                T(S.get('collar', S['topc'])),
                0.0042,
            )
            hands(S.get('cuff', S['topc']))
        else:
            clay(
                'collar',
                [('+', both(box(up(-0.05, 0.515, 0.075), (0.03, 0.05, 0.022), 0.01, M.Rotation(0.5, 4, 'Y') @ M.Rotation(-0.4, 4, 'Z'))))],
                T(S.get('collar', S['topc'])),
                0.0042,
            )
        if S.get('stud'):
            clay(
                'stud',
                [
                    (
                        '+',
                        both(
                            cone(
                                R(1) + V((-0.045 + i * 0.024, -0.052, 0.018 - i * 0.012)),
                                R(1) + V((-0.045 + i * 0.026, -0.068, 0.02 - i * 0.012)),
                                0.0085,
                                0.003,
                            )
                        ),
                    )
                    for i in range(4)
                ],
                T('#e6e1f5', 0),
                0.0028,
            )
    elif top in ('hoodie', 'sweater'):
        g = 0.018 if top == 'hoodie' else 0.01
        o = hem(
            [*chest(g), drop(0.0, 0.122 if top == 'hoodie' else 0.114), *[('+', sl(k, s, 0.074 * b**0.4, 0.056, 0.84), 0.02) for s, k in sd]],
            -0.02 if top == 'hoodie' else 0.02,
        )
        o.append(('+', cone(up(0.012, 0.43), up(0.012, 0.5), 0.095, 0.075), 0.03))
        o.append(
            ('+', ring(up(0.02, 0.525), 0.082, 0.03, M.Rotation(0.2, 4, 'X')), 0.02)
            if top == 'hoodie'
            else ('+', ring(up(0.012, 0.53), 0.062, 0.02), 0.01)
        )
        J = clay('hoodie', o, tc, 0.0054)
        hands(S.get('cuff', S['topc']))
        if top == 'hoodie' and role != 'bass':
            clay(
                'cord',
                [
                    (
                        '+',
                        both(
                            tube(
                                [up(-0.115 * b - 0.012, 0.47, 0.035), up(-0.125 * b - 0.016, 0.4, 0.04), up(-0.12 * b - 0.016, 0.33, 0.037)],
                                [0.006, 0.006, 0.009],
                            )
                        ),
                    )
                ],
                T(S.get('cuff', '#ffffff'), 0),
                0.003,
            )
        if S.get('stripe'):
            sc = T(S['stripe'])
            fs = [box(up(0, z), (0.7, 0.5, 0.021), 0.003) for z in (0.1, 0.19, 0.28, 0.37)]
            clay('bandS', o + [('&', (lambda p: np.min([q[0](p) for q in fs], 0), None, None))], sc, 0.0046, grow=0.0035)
            0 and clay(
                'bandS',
                [('+', box(up(0.012, z), (0.3, 0.3, 0.022), 0.004)) for z in (0.12, 0.23, 0.34)] + [('&', o[0][1], 0)]
                if 0
                else [('+', ring(up(0.008, z), 0.112 * b, 0.028, None, (1.18, 0.86, 0.95))) for z in (0.13, 0.24)],
                sc,
                0.0048,
            )
    else:  # tee, tank
        g = 0.006
        o = [('+', box(up(0.012, 0.31), (0.138 * b * S.get('sh', 1.0) + g, 0.09 * b + g, 0.165), 0.065, None, -0.12)), drop(0.0, 0.113)]
        o += (
            [('+', both(ell(R(1), (0.066, 0.066, 0.058))), 0.03)]
            + [('+', cone(R(s), R(s).lerp(E[k], 0.52), 0.064 * b**0.4 + 0.004, 0.066 * b**0.4), 0.03) for s, k in sd]
            if top == 'tee'
            else [('-', both(ell(R(1) + V((0.03, 0, 0)), (0.055, 0.1, 0.1))), 0.014)]
        )
        o = hem(o, S.get('hem', 0.02))
        o.append(neckcut if top != 'tank' else ('-', ell(up(-0.06, 0.52), (0.065, 0.1, 0.1)), 0.012))
        clay('tee', o, tc, 0.0052)
        if S.get('cuff'):
            clay('cuffs', [('+', cyl(W[k].lerp(E[k], 0.04), W[k].lerp(E[k], 0.27), 0.039 * ar, 0.044 * ar)) for s, k in sd], T(S['cuff'], 0), 0.0042)
    if S.get('turtle'):
        clay('turtle', [('+', cyl(up(0.016, 0.46), up(0.012, 0.6), 0.068, 0.061, 0.02))], T(S['tee']), 0.0045)
    if S.get('chain'):
        clay(
            'chain',
            [
                ('+', ring(up(-0.055, 0.47), 0.072, 0.0062, M.Rotation(0.95, 4, 'X'), (1, 1.1, 1))),
                ('+', ell(up(-0.128 * b**0.5, 0.4), (0.019, 0.008, 0.019))),
            ],
            T('#ffc93c', 0),
            0.003,
        )
    for g_ in S.get('more', ()):
        g_(up, S, role, sit, b, dict(R=R, E=E, W=W, F=F, Kn=Kn, dz=dz))
    # ---- the strap, over whatever is worn
    if role in ('lead', 'bass'):
        import bmesh

        dg = bpy.context.evaluated_depsgraph_get()
        vs = []
        fs = []
        for o in here().objects:
            if o.name.split('.')[0] in (('jacket', 'collar') if top in ('jacket', 'vest', 'suit', 'coat') else ('tee', 'hoodie')):
                me = o.evaluated_get(dg).to_mesh()
                k = len(vs)
                vs += [v.co.copy() for v in me.vertices]
                fs += [tuple(k + i for i in p.vertices) for p in me.polygons]
        bt2 = BVHTree.FromPolygons(vs, fs)
        h = HORN['bass' if bass and kind == 'offset' else kind]
        t = TAIL['bass' if bass and kind == 'offset' else kind]
        ribbon(
            [
                B @ V((h[0], h[1], -0.02)),
                up(-0.13, 0.33, 0.13),
                up(-0.07, 0.47, sw * 0.72),
                up(0.03, 0.535, sw * 0.6),
                up(0.12, 0.42, sw * 0.3),
                up(0.13, 0.2, -0.08),
                up(0.05, 0.12, -0.16 * b),
                B @ V((t[0] + 0.02, t[1], -0.035)),
            ],
            0.046,
            T(S.get('strap', '#221c30'), 0),
            bt2,
        )
    if inked:
        ink(coll)
    J = dict(S=S, sit=sit, b=b, w=w, up=up, H=H, R={'l': R(1), 'r': R(-1)}, E=E, W=W, hp={'l': hp(1), 'r': hp(-1)}, Kn=Kn, F=F, pv=Mh @ pv, dz=dz)
    if role in ('lead', 'bass'):
        J['B'] = B
    if role == 'drums':
        J.update(hl=hl, dl=dl, hr=hr, dr=dr, tr=tr)
    return coll, J
