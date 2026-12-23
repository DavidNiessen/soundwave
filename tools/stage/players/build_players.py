"""
Builds the players for the game: every character of the cast on every part, rigged and playing.

    blender -b --factory-startup -P tools/stage/players/build_players.py -- [id[:part] ...] [--out apps/web/public/players]

The characters are modelled by the files beside this one (cast.py and goofy.py say who they are,
people.py puts them together), each in the pose they play in. That pose is the rest pose here: a
hand already lies on its strings, so a loop only has to move the figure a little round it.

One file per character and part, <id>-<part>.figure (gzip): a JSON head, then plain arrays. See
apps/web/src/render/players/figure.ts for the reader. A vertex knows its place, its normal, its colour in the
figure's palette and up to three joints; the loop is one 3x4 matrix per joint and frame, in half
floats, that the vertex shader skins with.

Blender's axes: Z up, metres, a character faces -Y and their left is +X.
"""
import argparse
import gzip
import json
import math
import os
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402
from mathutils.kdtree import KDTree  # noqa: E402

import goofy  # noqa: E402
from people import KIT, build  # noqa: E402
from kit import new  # noqa: E402

PARTS = ('vocals', 'lead', 'bass', 'drums')
JOINTS = ['root', 'hips', 'spine', 'chest', 'head', 'uarm_l', 'larm_l', 'hand_l', 'uarm_r', 'larm_r', 'hand_r',
          'thigh_l', 'shin_l', 'foot_l', 'thigh_r', 'shin_r', 'foot_r', 'gear', 'tail', 'ride']
AT = {j: i for i, j in enumerate(JOINTS)}
FRAMES_PER_BEAT = 12
TAU = 2 * math.pi
# Blender to three.js: (x, y, z) -> (x, z, -y)
C = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
CI = C.inverted()

# How long an edge of each piece may get, metres: small where the eye looks.
EDGE = {'head': 0.016, 'hair': 0.016, 'handL': 0.0095, 'handR': 0.0095, 'fist': 0.0095, 'open': 0.0095, 'beard': 0.013,
        'needle': 0.012, 'curl': 0.013, 'pearl': 0.011, 'duck': 0.012, 'foam': 0.015}
EDGE_HEAD, EDGE_BODY = 0.013, 0.024
# Drawings pressed onto a face or a chest: flat colour, no shading and no outline.
DRAWN = {'eye', 'iris', 'gl', 'lid', 'brow', 'mouth', 'teeth', 'ton', 'lash', 'shade', 'plec', 'paintd'}
LEGS = {'pants', 'bare', 'socks'}
FEET = {'shoe', 'sole', 'tongue'}
CLOTH, SKIN, FLAT, PROP = 0, 1, 2, 3


# ---------------------------------------------------------------- which joints a point of the figure rides
def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def to_bone(p, a, b, ra, rb):
    a, b = np.array(a), np.array(b)
    ba = b - a
    h = np.clip(((p - a) @ ba) / max(1e-9, ba @ ba), 0, 1)
    return np.linalg.norm(p - a - h[:, None] * ba, axis=1) - (ra + (rb - ra) * h)


def past(p, a, m, b):
    """How far each point is past the joint `m` of a limb a-m-b, along the way the limb bends through it."""
    a, m, b = Vector(a), Vector(m), Vector(b)
    u = ((b - m).normalized() + (m - a).normalized()).normalized()
    return (p - np.array(m)) @ np.array(u)


def body_weights(p, J, arms=True):
    """Torso and arms: whichever a point is nearer to, blended where they meet."""
    W = np.zeros((len(p), len(JOINTS)))
    b, sh, up = J['b'], J['S'].get('sh', 1.0), J['up']
    base = up(0, 0)
    z = p[:, 2] - base.z
    k = smooth(0.08, 0.3, z)
    wide, deep = (0.125 + (0.142 * sh - 0.125) * k) * b, 0.1 * b
    q = np.hypot((p[:, 0] - base.x) / wide, (p[:, 1] - base.y) / deep)
    torso = np.maximum((q - 1) * np.minimum(wide, deep), -0.01)
    left = np.zeros(len(p))
    if arms:
        near = {}
        thick = J['S'].get('arm', 1.0) * (J['S'].get('biceps', 1.0))
        for s in 'lr':
            R, E, H = J['R'][s], J['E'][s], J['W'][s]
            near[s] = np.minimum(to_bone(p, R, E, 0.066 * max(1, thick * 0.8), 0.055 * thick), to_bone(p, E, H, 0.055 * thick, 0.045 * thick))
        for s in 'lr':
            R, E, H = J['R'][s], J['E'][s], J['W'][s]
            other = near['r' if s == 'l' else 'l']
            a = 1 / (1 + np.exp(np.clip((near[s] - np.maximum(torso, -0.004)) / 0.011, -40, 40)))
            a = np.where(near[s] < other, a, 0) * smooth(-0.07, 0.05, (p - np.array(R)) @ np.array((E - R).normalized()))
            low = smooth(-0.05, 0.05, past(p, R, E, H))
            W[:, AT['uarm_' + s]] = a * (1 - low)
            W[:, AT['larm_' + s]] = a * low
            left += a
    rest = 1 - np.clip(left, 0, 1)
    low, high = 1 - smooth(0.0, 0.16, z), smooth(0.13, 0.32, z)
    W[:, AT['hips']] += rest * low
    W[:, AT['chest']] += rest * high
    W[:, AT['spine']] += rest * np.clip(1 - low - high, 0, 1)
    return W


def leg_weights(p, J, skirt=False):
    W = np.zeros((len(p), len(JOINTS)))
    if skirt:
        W[:, AT['hips']] = 1
        return W
    d = {s: np.minimum(to_bone(p, J['hp'][s], J['Kn'][s], 0.09, 0.062), to_bone(p, J['Kn'][s], J['F'][s], 0.062, 0.05)) for s in 'lr'}
    side = 1 / (1 + np.exp(np.clip((d['l'] - d['r']) / 0.012, -40, 40)))
    for s, part in (('l', side), ('r', 1 - side)):
        hp, Kn, F = J['hp'][s], J['Kn'][s], J['F'][s]
        t = (p - np.array(hp)) @ np.array((Kn - hp).normalized())
        leg = smooth(-0.05, 0.12, t)
        low = smooth(-0.05, 0.05, past(p, hp, Kn, F))
        W[:, AT['hips']] += part * (1 - leg)
        W[:, AT['thigh_' + s]] = part * leg * (1 - low)
        W[:, AT['shin_' + s]] = part * leg * low
    return W


def rigid(n, joint):
    W = np.zeros((n, len(JOINTS)))
    W[:, AT[joint]] = 1
    return W


def nearest(p, places):
    c = Vector(p.mean(0))
    return min('lr', key=lambda s: (c - places[s]).length)


def weights(o, name, p, J, role):
    if o.get('head'):
        return rigid(len(p), 'head')
    if name in ('handL', 'handR', 'fist', 'open'):
        return rigid(len(p), 'hand_' + nearest(p, J['W']))
    if name == 'plec' or name.startswith('gm'):
        return rigid(len(p), 'hand_r')
    if name.startswith('gs'):
        return rigid(len(p), 'hand_' + nearest(p, {'l': J['hl'], 'r': J['hr']}))
    if name.startswith('gx') or (name.startswith('str') and name != 'strap'):
        return rigid(len(p), 'gear')
    if name.startswith('gk'):
        W = rigid(len(p), 'root')
        q = p - np.array(KIT['ride'])
        plate = (np.linalg.norm(q[:, :2], axis=1) < 0.26) & (np.abs(q[:, 2]) < 0.075)
        W[plate] = rigid(int(plate.sum()), 'ride')
        return W
    if name in FEET or name in ('ears', 'nost'):
        return rigid(len(p), 'foot_' + nearest(p, J['F']))
    if name in LEGS:
        return leg_weights(p, J, name == 'pants' and J['S']['legs'] == 'skirt' and not J['sit'])
    if name in ('dtail', 'dsp'):
        W = rigid(len(p), 'hips')
        k = smooth(0.05, 0.3, np.linalg.norm(p - np.array(J['up'](0.08, -0.02)), axis=1))
        W[:, AT['hips']], W[:, AT['tail']] = 1 - k, k
        return W
    if name in ('tail', 'belt'):
        return rigid(len(p), 'hips')
    W = body_weights(p, J, arms=name not in ('strap', 'tie', 'chain', 'pearl', 'cord', 'paintd', 'belt2', 'soil', 'turtle'))
    if name == 'chest':
        # the neck turns with the head
        k = smooth(0.5, 0.63, p[:, 2] - J['up'](0, 0).z)[:, None]
        W = W * (1 - k) + rigid(len(p), 'head') * k
    return W


# ---------------------------------------------------------------- the figure as plain arrays
def lit_of(o, me):
    """The figure's own colour of a piece's material ('#rrggbb'), or None where each face has its own."""
    m = me.materials[0].name.split('.')[0]
    kind = SKIN if m.startswith('S#') else CLOTH
    if '#' in m:
        return '#' + m.split('#')[1][:6], kind
    n = me.materials[0].node_tree.nodes
    if any(x.type == 'VERTEX_COLOR' for x in n):
        return None, PROP
    for t in ('EMISSION', 'MIX'):
        for x in n:
            if x.type == t:
                sock = x.inputs[0] if t == 'EMISSION' else x.inputs[7]
                if not sock.is_linked:
                    return hexa(sock.default_value), kind
    return None, PROP


def srgb(x):
    return 12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055


def hexa(c):
    return '#%02x%02x%02x' % tuple(max(0, min(255, round(srgb(max(0.0, min(1.0, v))) * 255))) for v in list(c)[:3])


def ink_of(name):
    """How thick the outline round a piece is, tenths of a millimetre."""
    if name in DRAWN or name in ('needle', 'stripe') or (name.startswith('str') and name != 'strap'):
        return 0
    if name.startswith('gk'):
        return 52
    if name[0] == 'g' and name[:2] in ('gx', 'gm', 'gs') or name == 'strap':
        return 42
    if name in ('handL', 'handR', 'fist', 'open'):
        return 55
    return 68


def reduce(o, edge):
    """Fewer triangles, the most where the piece bends most; its smooth normals are taken from the original."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    kd = KDTree(len(me.vertices))
    for i, v in enumerate(me.vertices):
        kd.insert(v.co, i)
    kd.balance()
    normals = [v.normal.copy() for v in me.vertices]
    area = sum(f.area for f in me.polygons)
    have = sum(len(f.vertices) - 2 for f in me.polygons)
    want = max(40, area / (0.433 * edge * edge))
    if have > want:
        t = bpy.data.objects.new('t', me)
        bpy.context.scene.collection.objects.link(t)
        mod = t.modifiers.new('d', 'DECIMATE')
        mod.ratio = want / have
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(t.evaluated_get(dg))
        bpy.data.objects.remove(t)
    out = []
    for v in me.vertices:
        n = Vector()
        for _, i, d in kd.find_n(v.co, 4):
            n += normals[i] / (d + 1e-4)
        out.append(n.normalized())
    return me, out


def hidden(name, S):
    """Whether the body under the clothes can be left out below the neckline."""
    return name == 'chest' and S['top'] != 'tank'


def gather(coll, J, role):
    """Every piece of the figure in one set of arrays."""
    S = J['S']
    P, N, W, col, tri = [], [], [], [], []
    palette, count = {}, 0
    bpy.context.view_layer.update()
    for o in list(coll.objects):
        if o.type != 'MESH':
            continue
        name = o.name.split('.')[0]
        drawn = name in DRAWN
        prop = name[0] == 'g' and name[:2] in ('gx', 'gk', 'gm', 'gs') and name != 'glass' or name.startswith('str') and name != 'strap'
        if drawn:
            # only the face of the drawing: its thickness is never seen
            me = o.data
            if name == 'plec':
                me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
            normals = [v.normal.copy() for v in me.vertices]
            if name != 'plec' and len(me.polygons) > 60:
                me, normals = reduce_flat(o)
        elif prop:
            me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
            normals = [v.normal.copy() for v in me.vertices]
        else:
            me, normals = reduce(o, EDGE.get(name, EDGE_HEAD if o.get('head') else EDGE_BODY))
        mw = o.matrix_world
        rot = mw.to_3x3().inverted().transposed()
        p = np.array([mw @ v.co for v in me.vertices])
        n = np.array([(rot @ v).normalized() for v in normals])
        if not len(p):
            continue
        w = weights(o, name, p, J, role)
        lit, kind = lit_of(o, o.data)
        if drawn:
            kind = FLAT
        elif o.data.materials[0].name.split('.')[0] in ('crumbf', 'card', 'ndl', 'Min', 'Ink2'):
            kind = FLAT
        thick = ink_of(name)
        faces = colours_of(me) if lit is None else None
        me.calc_loop_triangles()
        cut = J['up'](0, 0.4).z if hidden(name, S) else None
        remap = {}
        for t in me.loop_triangles:
            if cut is not None and all(p[i][2] < cut for i in t.vertices):
                continue
            colour = lit or faces[t.polygon_index]
            role_ = None
            if kind == PROP:
                if name.endswith('paint'):
                    role_ = 'finish'
            elif kind == CLOTH and not drawn:
                if name in LEGS and lit == S['legc']:
                    role_ = 'bottom'
                elif lit == S['topc'] and name not in LEGS | FEET | {'strap'}:
                    role_ = 'top'
            key = (colour, kind, thick, role_)
            c = palette.setdefault(key, len(palette))
            ids = []
            for i in t.vertices:
                at = remap.get((i, c))
                if at is None:
                    at = remap[(i, c)] = count
                    count += 1
                    P.append(p[i])
                    N.append(n[i])
                    W.append(w[i])
                    col.append(c)
                ids.append(at)
            tri.append(ids)
    return np.array(P), np.array(N), np.array(W), np.array(col), np.array(tri), list(palette)


def reduce_flat(o):
    me = o.data
    t = bpy.data.objects.new('t', me.copy())
    bpy.context.scene.collection.objects.link(t)
    mod = t.modifiers.new('d', 'DECIMATE')
    mod.ratio = max(0.2, 60 / len(me.polygons))
    out = bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(t)
    return out, [v.normal.copy() for v in out.vertices]


def colours_of(me):
    a = me.color_attributes['Col']
    return [hexa(a.data[f.loop_indices[0]].color) for f in me.polygons]


# ---------------------------------------------------------------- the loops
def about(p, rot):
    return Matrix.Translation(p) @ rot.to_4x4() @ Matrix.Translation(-Vector(p))


def lean(pitch=0.0, roll=0.0, yaw=0.0):
    """Forward, to the character's left, and turning left, in degrees."""
    r = math.radians
    return Matrix.Rotation(r(yaw), 3, 'Z') @ Matrix.Rotation(r(roll), 3, 'Y') @ Matrix.Rotation(r(pitch), 3, 'X')


def on(b, sharp=1.0):
    """1 on the beat, 0 half way to the next."""
    return (0.5 + 0.5 * math.cos(TAU * b)) ** sharp


def frame(d, side):
    x = d.normalized()
    y = (side - x * side.dot(x)).normalized()
    return Matrix((x, y, x.cross(y))).transposed()


def limb(a, m, e, a2, e2, turn=None):
    """
    Where the two bones of a limb a-m-e go when it starts at a2 and reaches for e2: their matrices,
    and where the limb ends (short of e2 when that is out of reach). It keeps bending the way it did.
    """
    l1, l2 = (m - a).length, (e - m).length
    pole = m - (a + e) / 2
    if turn:
        pole2 = turn @ pole
    else:
        pole2 = pole
    to = e2 - a2
    d = max(abs(l1 - l2) + 1e-3, min(l1 + l2 - 1e-4, to.length))
    u = to.normalized()
    x = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
    side = (pole2 - u * pole2.dot(u)).normalized()
    m2 = a2 + u * x + side * math.sqrt(max(0.0, l1 * l1 - x * x))
    end = a2 + u * d
    out = []
    for p, q, p2, q2 in ((a, m, a2, m2), (m, e, m2, end)):
        r = frame(q2 - p2, side) @ frame(q - p, pole).inverted()
        out.append(Matrix.Translation(p2) @ r.to_4x4() @ Matrix.Translation(-p))
    return out[0], out[1], end


# How each character moves: how far they bounce, sway and nod (1 is the usual), and whether they
# move in steps, like a machine.
STYLE = {
    'gus': dict(bob=1.3, sway=1.5), 'boxy': dict(steps=2, nod=0.6), 'chomp': dict(bob=1.5, sway=1.3), 'boo': dict(sway=1.8, nod=0.7),
    'mabel': dict(bob=0.8, nod=0.7), 'flex': dict(bob=1.2, sway=0.7), 'gary': dict(nod=2.0, sway=0.5), 'gill': dict(sway=1.3, nod=0.5),
    'duke': dict(nod=1.6), 'dez': dict(bob=0.8, nod=1.5), 'vex': dict(bob=0.6), 'moss': dict(bob=0.7, sway=1.4), 'kit': dict(bob=1.5),
    'peel': dict(sway=1.6), 'spike': dict(sway=0.6, bob=0.7), 'suds': dict(sway=1.4), 'ace': dict(sway=1.5), 'jinx': dict(nod=1.5),
}


def strum(b, bass):
    """Down and up across the strings: every half beat, down on the beat (a bass plucks more gently)."""
    return math.cos(TAU * b * 2) * (0.35 if bass else 1.0) * (0.75 + 0.25 * on(b))


# Where along the neck the fretting hand goes over four beats, metres from where it rests.
RIFF = {'lead': (0.0, -0.05, -0.1, -0.035), 'bass': (0.0, -0.045, -0.09, -0.02)}


def slide(b, role):
    at = RIFF[role]
    i = int(b) % 4
    t = b - int(b)
    k = min(1.0, max(0.0, (t - 0.72) / 0.28))
    k = k * k * (3 - 2 * k)
    return at[i] * (1 - k) + at[(i + 1) % 4] * k


def pose(b, J, role):
    """The matrices (rest to pose) of every joint at beat `b` of the loop."""
    S = J['S']
    st = STYLE.get(S['id'], {})
    if st.get('steps'):
        # a machine's moves: held, then quickly on to the next
        n = st['steps'] * 2
        i, t = divmod(b * n, 1)
        b_ = (i + min(1, t / 0.35)) / n
    else:
        b_ = b
    bob, sway, nod = (st.get(k, 1.0) for k in ('bob', 'sway', 'nod'))
    beats = 8 if role == 'vocals' else 4
    side = math.sin(TAU * b_ / 4)
    slow = math.sin(TAU * b_ / beats)
    up = J['up']
    T = {'root': Matrix.Identity(4)}
    hips = J['H']
    if J['sit']:
        off = Vector((0.006 * side, 0, -0.008 * bob * on(b_)))
        T['hips'] = Matrix.Translation(off)
        chest = lean(2 + 3 * on(b_) * bob, 2 * side * sway, 3 * side)
    else:
        # the weight goes from foot to foot, down on every beat
        off = Vector((0.032 * side * sway, 0.006, -0.012 - 0.03 * bob * on(b_)))
        T['hips'] = Matrix.Translation(off) @ about(hips, lean(yaw=4 * side * sway, roll=-2.5 * side * sway))
        chest = lean({'vocals': -2}.get(role, 0) + 3.5 * on(b_) * bob, 3.5 * side * sway, (5 if role == 'vocals' else 2) * slow)
    waist = up(0, 0.13)
    T['chest'] = T['hips'] @ about(waist, chest)
    T['spine'] = T['hips'] @ about(waist, Matrix.Identity(3).lerp(chest, 0.5))
    head = {'vocals': lean(-3 + 4 * math.sin(TAU * b_ / 2) * nod, -5 * side, 7 * slow), 'drums': lean(-2 + 8 * on(b_) * nod, 3 * side, 6 * slow)}.get(
        role, lean(-2 + 9 * on(b_, 1.5) * nod, 4 * side, 6 * slow))
    T['head'] = T['chest'] @ about(J['pv'], head)
    T['gear'] = T['chest']
    T['tail'] = T['hips'] @ about(up(0.1, -0.04), lean(yaw=16 * math.sin(TAU * b_ / 2), pitch=4 * on(b_)))
    T['ride'] = Matrix.Identity(4)
    hand = {}
    if role in ('lead', 'bass'):
        B = J['B']
        T['gear'] = T['chest'] @ about(B.translation, Matrix.Rotation(math.radians(1.6 * side), 3, B.to_3x3().col[2]))
        reach = sum((J[a]['l'] - J[c]['l']).length for a, c in (('R', 'E'), ('E', 'W'))) * 0.992
        along = B.to_3x3().col[0].normalized()
        move = slide(b_, role)
        shoulder = T['chest'] @ J['R']['l']
        for _ in range(12):
            hand['l'] = T['gear'] @ Matrix.Translation(along * move)
            if (hand['l'] @ J['W']['l'] - shoulder).length < reach:
                break
            move -= 0.01
        s = strum(b_, role == 'bass')
        across, out = B.to_3x3().col[1].normalized(), B.to_3x3().col[2].normalized()
        hand['r'] = T['gear'] @ Matrix.Translation(across * 0.02 * s + out * 0.003) @ about(J['W']['r'], Matrix.Rotation(math.radians(7 * s), 3, out))
    elif role == 'vocals':
        # the microphone stays at the mouth
        hand['r'] = T['head']
        lift = {'horns': 0.05, 'two': 0.04, 'point': 0.03}.get(S.get('pose', 'horns'), 0.03)
        turn = lean(roll=9 * side, yaw=8 * slow, pitch=5 * on(b_))
        hand['l'] = T['chest'] @ Matrix.Translation(Vector((0.03 * slow - 0.015, -0.02 * side, lift * (on(b_) - 0.8)))) @ about(J['W']['l'], turn)
    else:
        # The left hand plays the snare on two and four, with a light tap between; the right rides the cymbal.
        def blow(times, high):
            t = min((times_ - b) % beats for times_ in times)
            since = min((b - times_) % beats for times_ in times)
            down = max(0.0, 1 - t / 0.3) ** 1.6
            rest = max(0.0, 1 - since / 0.24) ** 1.3
            return high * (1 - max(down, rest))

        left = blow((1, 3), 1.0)
        light = blow((0.5, 1.75, 2.5), 0.45)
        left = min(left, 1 - (0.45 - light)) if left > 0.5 else left
        W, hl, dl = J['W']['l'], J['hl'], J['dl']
        axis = dl.cross(Vector((0, 0, 1))).normalized()
        hand['l'] = Matrix.Translation(Vector((0.01, 0.03, 0.13)) * left) @ about(W, Matrix.Rotation(math.radians(34 * left), 3, axis))
        # where the right hand is as the stick lands, and where it is lifted to
        tr = J['tr']
        # (the stick runs on from the forearm: a line from the elbow to the cymbal)
        elbow = J['R']['r'] + Vector((-0.17, 0.03, -0.13))
        hit_d = (tr - elbow).normalized()
        low = tr - hit_d * 0.3
        rest_d = J['dr'].normalized()
        big = blow((0, 2), 1.0)
        small = blow((1, 3), 0.55)
        lift = min(big, small + 0.45) if big > 0.5 else big
        if small < 0.3:
            lift = min(lift, small)
        high_at, high_d = Vector((-0.4, -0.1, 1.42)), Vector((0.35, -0.35, 0.85)).normalized()
        at = low.lerp(high_at, lift)
        d = hit_d.slerp(high_d, lift)
        r = rest_d.rotation_difference(d).to_matrix()
        hand['r'] = Matrix.Translation(at) @ r.to_4x4() @ Matrix.Translation(-J['hr'])
        since = min(b % 1.0, 1.0)
        rock = 9 * math.exp(-since * 3.2) * math.cos(since * 15)
        T['ride'] = about(Vector(KIT['ride']), lean(pitch=rock, roll=rock * 0.6))
    for s in 'lr':
        shoulder = T['chest'] @ J['R'][s]
        want = hand[s] @ J['W'][s]
        ua, la, end = limb(J['R'][s], J['E'][s], J['W'][s], shoulder, want, T['chest'].to_3x3() if role != 'drums' else None)
        T['uarm_' + s], T['larm_' + s] = ua, la
        T['hand_' + s] = Matrix.Translation(end - want) @ hand[s]
    for s in 'lr':
        foot = Matrix.Identity(4)
        F = J['F'][s]
        if J['sit']:
            if s == 'r':
                foot = about(F + Vector((0, 0.03, -0.09)), lean(pitch=-9 * (1 - on(b, 2))))
        elif s == 'r' and st.get('steps') is None:
            # keeping time with the toes, on the heel
            foot = about(F + Vector((0, 0.04, -0.09)), lean(pitch=-11 * (1 - on(b_)) * min(1.2, bob)))
        th, shin, end = limb(J['hp'][s], J['Kn'][s], F, T['hips'] @ J['hp'][s], foot @ F)
        T['thigh_' + s], T['shin_' + s] = th, shin
        T['foot_' + s] = Matrix.Translation(end - foot @ F) @ foot
    return T


def half(a):
    return np.asarray(a, dtype=np.float32).astype('<f2')


# ---------------------------------------------------------------- writing it down
def octa(n):
    n = n / np.maximum(1e-9, np.abs(n).sum(1))[:, None]
    xy = n[:, :2].copy()
    low = n[:, 2] < 0
    fold = (1 - np.abs(n[:, 1::-1])) * np.where(n[:, :2] >= 0, 1, -1)
    xy[low] = fold[low]
    return np.clip(np.round(xy * 127), -127, 127).astype(np.int8)


def spun(tri, n):
    """Vertices in the order the triangles meet them, so neighbours in the file are neighbours on the figure."""
    order = np.full(n, -1)
    k = 0
    for i in tri.reshape(-1):
        if order[i] < 0:
            order[i] = k
            k += 1
    return order


def delta(a):
    d = a.astype(np.int64)
    d[1:] -= a[:-1].astype(np.int64)
    return (d & 0xFFFF).astype('<u2')


def planes(a):
    """16-bit values as all their low bytes, then all their high ones: packs smaller."""
    b = np.frombuffer(a.astype('<u2').tobytes(), np.uint8)
    return b[0::2].tobytes() + b[1::2].tobytes()


def write(path, cid, role, J, arrays):
    P, N, W, col, tri, palette = arrays
    S = J['S']
    k = S.get('tall', 1.0) if role != 'drums' else 1.0
    place = C @ Matrix.Translation((0, 0, -J['dz'] * k)) @ Matrix.Scale(k, 4)
    back = place.inverted()
    order = spun(tri, len(P))
    inv = np.argsort(order)
    P, N, W, col, tri = P[inv], N[inv], W[inv], col[inv], order[tri]
    m = np.array(place)
    P = P @ m[:3, :3].T + m[:3, 3]
    N = N @ np.array(C)[:3, :3].T
    beats = 8 if role == 'vocals' else 4
    n = beats * FRAMES_PER_BEAT
    rows = np.zeros((n, len(JOINTS), 12))
    for i in range(n):
        T = pose(i / FRAMES_PER_BEAT, J, role)
        for j, name in enumerate(JOINTS):
            rows[i, j] = np.array(place @ T[name] @ back)[:3].reshape(-1)
    lo, hi = P.min(0), P.max(0)
    size = np.maximum(hi - lo, 1e-6)
    top = np.argsort(-W, axis=1)[:, :3]
    share = np.take_along_axis(W, top, 1)
    share = np.where(share < 0.02, 0, share)
    share = np.round(share / share.sum(1)[:, None] * 255).astype(int)
    share[:, 0] += 255 - share.sum(1)
    q = np.round((P - lo) / size * 65535).astype(int)
    head = {
        'v': 1, 'id': cid, 'part': role, 'verts': len(P), 'tris': len(tri), 'joints': len(JOINTS), 'frames': n, 'beats': beats,
        'min': [round(float(x), 5) for x in lo], 'size': [round(float(x), 5) for x in size],
        # colour, kind (0 cloth, 1 skin, 2 flat, 3 instrument), outline in tenths of a millimetre, what a player's own colour replaces
        'palette': [[c, kind, round(ink * k), *([slot] if slot else [])] for c, kind, ink, slot in palette],
        'finish': S['inst'],
    }
    assert len(P) < 65536 and len(palette) <= 48, (len(P), len(palette))
    text = json.dumps(head, separators=(',', ':')).encode()
    text += b' ' * (-(len(text) + 4) % 4)
    body = struct.pack('<I', len(text)) + text
    body += b''.join(planes(delta(q[:, i])) for i in range(3))
    o = octa(N)
    body += o[:, 0].tobytes() + o[:, 1].tobytes() + col.astype(np.uint8).tobytes()
    body += b''.join(np.where(share[:, i] > 0, top[:, i], 0).astype(np.uint8).tobytes() for i in range(3))
    body += b''.join(share[:, i].astype(np.uint8).tobytes() for i in range(3))
    body += b''.join(planes(delta(tri[:, i])) for i in range(3))
    anim = half(rows).view('<u2')
    # joint by joint over the frames, each value next to the same one a frame later
    body += planes(delta(anim.transpose(1, 2, 0).reshape(-1)))
    with open(path, 'wb') as f:
        f.write(gzip.compress(body, 9, mtime=0))
    return len(P), len(tri), os.path.getsize(path)


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument('who', nargs='*', help='character ids, or id:part (all of them when none are named)')
    ap.add_argument('--out', default='apps/web/public/players')
    args = ap.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)
    jobs = []
    for w in args.who or [c['id'] for c in goofy.CAST]:
        cid, _, part = w.partition(':')
        jobs += [(cid, p) for p in ([part] if part else PARTS)]
    for cid, role in jobs:
        t = time.time()
        new('x')
        coll, J = build(goofy.BY[cid], role, inked=False)
        n = write(os.path.join(args.out, '%s-%s.figure' % (cid, role)), cid, role, J, gather(coll, J, role))
        print('player %s:%s %d verts %d tris %d KB %.1f s' % (cid, role, n[0], n[1], n[2] // 1024, time.time() - t))


try:
    main()
except Exception:
    import traceback
    traceback.print_exc()
    sys.exit(1)
