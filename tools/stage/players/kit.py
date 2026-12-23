"""
The clay kit the players are modelled with: smooth shapes from signed distances (each a function
with its low and high corner), drawings pressed onto a surface, flat comic materials and ink outlines.
"""

import bpy, math, os, sys
import numpy as np, openvdb
from mathutils import Vector as V, Matrix as M
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'aurora'))
import instruments

TAU = 2 * math.pi


def lin(h):
    h = h.lstrip('#')
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# ---- signed distances: each is (function, low corner, high corner)
def ell(c, r, rot=None):
    c = np.array(c, float)
    r = np.array(r if hasattr(r, '__len__') else (r,) * 3, float)
    R = None if rot is None else np.array(rot.to_3x3())

    def f(p):
        q = p - c
        if R is not None:
            q = q @ R
        k0 = np.linalg.norm(q / r, axis=-1)
        k1 = np.linalg.norm(q / (r * r), axis=-1)
        return np.where(k1 < 1e-6, -r.min(), k0 * (k0 - 1) / np.maximum(k1, 1e-6))

    m = r.max() if R is not None else r
    return f, c - m, c + m


def cone(a, b, ra, rb=None):
    rb = ra if rb is None else rb
    a = np.array(a, float)
    b = np.array(b, float)
    ba = b - a
    L = max(1e-9, (ba @ ba))

    def f(p):
        q = p - a
        h = np.clip((q @ ba) / L, 0, 1)
        return np.linalg.norm(q - h[..., None] * ba, axis=-1) - (ra + (rb - ra) * h)

    m = max(ra, rb)
    return f, np.minimum(a, b) - m, np.maximum(a, b) + m


def box(c, h, r=0.02, rot=None, taper=0.0):
    c = np.array(c, float)
    h = np.array(h, float)
    R = None if rot is None else np.array(rot.to_3x3())

    def f(p):
        q = p - c
        if R is not None:
            q = q @ R
        hh = np.broadcast_to(h, q.shape).copy()
        if taper:
            s = 1 - taper * np.clip(q[..., 2] / h[2], -1, 1)
            hh[..., 0] = h[0] * s
            hh[..., 1] = h[1] * s
        d = np.abs(q) - (hh - r)
        return np.linalg.norm(np.maximum(d, 0), axis=-1) + np.minimum(d.max(-1), 0) - r

    m = (np.linalg.norm(h) if R is not None else h) * (1 + abs(taper))
    return f, c - m, c + m


def ring(c, R_, r, rot=None, sq=(1, 1, 1)):
    c = np.array(c, float)
    Q = None if rot is None else np.array(rot.to_3x3())
    sq = np.array(sq, float)

    def f(p):
        q = p - c
        if Q is not None:
            q = q @ Q
        q = q / sq
        return (np.hypot(np.hypot(q[..., 0], q[..., 1]) - R_, q[..., 2]) - r) * sq.min()

    m = (R_ + r) * sq.max()
    return f, c - m, c + m


def tube(points, radii, k=0):
    fs = [cone(a, b, ra, rb) for a, b, ra, rb in zip(points, points[1:], radii, radii[1:])]
    return (lambda p: np.min([f(p) for f, _, _ in fs], axis=0)), np.min([l for _, l, _ in fs], 0), np.max([h for _, _, h in fs], 0)


def flip(s):  # mirrored left to right
    f, l, h = s
    return (lambda p: f(p * np.array([-1, 1, 1]))), np.array([-h[0], l[1], l[2]]), np.array([-l[0], h[1], h[2]])


def both(s):
    f, l, h = s
    g, l2, h2 = flip(s)
    return (lambda p: np.minimum(f(p), g(p))), np.minimum(l, l2), np.maximum(h, h2)


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def clay(name, ops, mat, vox=0.006, coll=None, grow=0.0):
    adds = [o for o in ops if o[0] == '+']
    lo = np.min([o[1][1] for o in adds], 0) - 0.03 - grow
    hi = np.max([o[1][2] for o in adds], 0) + 0.03 + grow
    n = np.ceil((hi - lo) / vox).astype(int) + 1
    ax = [lo[i] + vox * np.arange(n[i]) for i in range(3)]
    P = np.stack(np.meshgrid(*ax, indexing='ij'), -1)
    d = None
    for o in ops:
        op, s = o[0], o[1]
        k = o[2] if len(o) > 2 else 0.0
        e = s[0](P)
        if d is None:
            d = e
        elif op == '+':
            d = smin(d, e, k)
        elif op == '-':
            d = -smin(-d, e, k)
        else:
            d = -smin(-d, -e, k)
    d = d - grow
    g = openvdb.FloatGrid(1.0)
    g.copyFromArray(np.clip(d / vox, -3, 3).astype(np.float32))
    pts, tri, quad = g.convertToPolygons(0.0, 0.0)
    me = bpy.data.meshes.new(name)
    me.from_pydata((np.array(pts) * vox + lo).tolist(), [], [tuple(int(i) for i in f) for f in tri] + [tuple(int(i) for i in f) for f in quad])
    me.update()
    o = bpy.data.objects.new(name, me)
    (coll or here()).objects.link(o)
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.materials.append(mat)
    s = o.modifiers.new('s', 'SMOOTH')
    s.factor = 0.5
    s.iterations = 3
    return o


# ---- materials
MATS = {}
CURRENT = [None]


def here():
    return CURRENT[0]


# ---- things laid on a surface: an outline (x, z) seen from the front, pressed onto `on`
def tree(o):
    dg = bpy.context.evaluated_depsgraph_get()
    return BVHTree.FromObject(o, dg)


def decal(name, outline, on, mt, lift=0.003, thick=0.004, step=0.006, frm=(0, -1, 0)):
    import bmesh
    from mathutils.geometry import tessellate_polygon, delaunay_2d_cdt

    t = on if isinstance(on, BVHTree) else tree(on)
    xs = [p[0] for p in outline]
    zs = [p[1] for p in outline]
    pts = [V(p) for p in outline]
    n = len(pts)
    e = [(i, (i + 1) % n) for i in range(n)]
    from mathutils.geometry import intersect_point_tri_2d

    x = min(xs)
    while x < max(xs):
        z = min(zs)
        while z < max(zs):
            ins = False
            j = n - 1
            for i in range(n):
                a, b = pts[i], pts[j]
                if (a.y > z) != (b.y > z) and x < (b.x - a.x) * (z - a.y) / (b.y - a.y) + a.x:
                    ins = not ins
                j = i
            if ins:
                pts.append(V((x, z)))
            z += step
        x += step
    vs, _, fs, *_ = delaunay_2d_cdt(pts, e, [], 1, 1e-6)
    d = V(frm)
    co = []
    for v in vs:
        h = t.ray_cast(V((v.x, 0, v.y)) + d * 1.5, -d)
        p, nn = (h[0], h[1]) if h[0] else (V((v.x, -0.2, v.y)), d)
        co.append(p + nn * lift)
    me = bpy.data.meshes.new(name)
    me.from_pydata(co, [], fs)
    me.update()
    o = bpy.data.objects.new(name, me)
    here().objects.link(o)
    me.materials.append(mt)
    if sum((p.normal.y for p in me.polygons)) > 0:
        me.flip_normals()
    s = o.modifiers.new('t', 'SOLIDIFY')
    s.thickness = thick
    s.offset = 1
    b = o.modifiers.new('b', 'BEVEL')
    b.width = thick * 0.4
    b.segments = 2
    b.angle_limit = 0.8
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    return o


def oval(cx, cz, rx, rz, n=40, p=2.0, tilt=0.0):
    out = []
    for i in range(n):
        a = TAU * i / n
        c, s = math.cos(a), math.sin(a)
        x = rx * math.copysign(abs(c) ** (2 / p), c)
        z = rz * math.copysign(abs(s) ** (2 / p), s)
        out.append((cx + x * math.cos(tilt) - z * math.sin(tilt), cz + x * math.sin(tilt) + z * math.cos(tilt)))
    return out


def stroke(points, widths, steps=8):
    """A brush stroke: outline round a smoothed line."""
    P = [V(p) for p in points]
    Q = []
    n = len(P)
    for i in range(n - 1):
        p0 = P[max(0, i - 1)]
        p1 = P[i]
        p2 = P[i + 1]
        p3 = P[min(n - 1, i + 2)]
        for s in range(steps + (i == n - 2)):
            t = s / steps
            Q.append(
                (
                    0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t**3),
                    widths[i] + (widths[i + 1] - widths[i]) * t,
                )
            )
    L, R = [], []
    for i, (q, w) in enumerate(Q):
        d = (Q[min(i + 1, len(Q) - 1)][0] - Q[max(i - 1, 0)][0]).normalized()
        nrm = V((-d.y, d.x))
        L.append(tuple(q + nrm * w / 2))
        R.append(tuple(q - nrm * w / 2))
    return L + R[::-1]


# ---- instruments from the game
def solid(bm):
    """
    The faces of the closed pieces. An open one (a drum's skin) has no outside to find, so it keeps
    the side it was made to face.
    """
    seen, out = set(), []
    for f in bm.faces:
        if f in seen:
            continue
        piece, todo, closed = [], [f], True
        seen.add(f)
        while todo:
            g = todo.pop()
            piece.append(g)
            for e in g.edges:
                closed = closed and len(e.link_faces) > 1
                for n in e.link_faces:
                    if n not in seen:
                        seen.add(n)
                        todo.append(n)
        if closed:
            out += piece
    return out


def put(parts, name, finish=None):
    import bmesh

    out = []
    for kind, bm in parts.bm.items():
        if not bm.verts:
            continue
        bmesh.ops.recalc_face_normals(bm, faces=solid(bm))
        me = bpy.data.meshes.new(name + kind)
        bm.to_mesh(me)
        o = bpy.data.objects.new(name + kind, me)
        here().objects.link(o)
        me.materials.append(
            painted('I' + kind, {'paint': 0.22, 'matte': 0.6, 'metal': 0.25}[kind], 1.0 if kind == 'metal' else 0.0, 0.6 if kind == 'paint' else 0.0)
        )
        m = o.modifiers.new('b', 'EDGE_SPLIT')
        m.split_angle = 0.7
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        out.append(o)
    return out


# ---- a fresh scene, the studio, a picture
def new(name):
    for c in list(bpy.data.collections):
        if c.name.startswith('P_'):
            bpy.data.collections.remove(c)
    for o in list(bpy.context.scene.collection.all_objects):
        bpy.data.objects.remove(o)
    bpy.data.orphans_purge(do_recursive=True)
    MATS.clear()
    person(name)


def person(name):
    c = bpy.data.collections.new('P_' + name)
    bpy.context.scene.collection.children.link(c)
    CURRENT[0] = c
    return c


def footbed(p, y0, y1, r0, r1, z, h):
    """A sole: two rounds joined, flat top and bottom."""
    a, b = p(0, y0, 0), p(0, y1, 0)
    a = np.array(a[:2])
    b = np.array(b[:2])
    ba = b - a

    def f(q):
        w = q[..., :2] - a
        t = np.clip((w @ ba) / (ba @ ba), 0, 1)
        d = np.linalg.norm(w - t[..., None] * ba, axis=-1) - (r0 + (r1 - r0) * t)
        e = np.stack([d + 0.012, np.abs(q[..., 2] - z) - h + 0.012], -1)
        return np.linalg.norm(np.maximum(e, 0), axis=-1) + np.minimum(e.max(-1), 0) - 0.012

    m = max(r0, r1) + 0.01
    return f, np.array([*(np.minimum(a, b) - m), z - h]), np.array([*(np.maximum(a, b) + m), z + h])


def spike(a, b, c, r, flat=1.0):
    return tube([a, b, c], [r, r * 0.72, r * 0.06])


def toon(name, base, shade, dots=0.26):
    """Two flat tones with a band of printed dots between them."""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree.nodes
    L = m.node_tree.links.new
    n.clear()

    def N(t, **kw):
        o = n.new(t)
        [setattr(o, k, v) for k, v in kw.items()]
        return o

    def ma(op, a, b=None):
        o = N('ShaderNodeMath', operation=op)
        for i, x in enumerate((a, b)):
            if x is None:
                continue
            if isinstance(x, (int, float)):
                o.inputs[i].default_value = x
            else:
                L(x, o.inputs[i])
        return o.outputs[0]

    d = N('ShaderNodeBsdfDiffuse')
    d.inputs[0].default_value = (1, 1, 1, 1)
    s = N('ShaderNodeShaderToRGB')
    L(d.outputs[0], s.inputs[0])
    g = N('ShaderNodeRGBToBW')
    L(s.outputs[0], g.inputs[0])
    lum = g.outputs[0]
    tc = N('ShaderNodeTexCoord')
    mp = N('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (150 * 1.15, 150, 1)
    L(tc.outputs['Window'], mp.inputs[0])
    rt = N('ShaderNodeMapping')
    rt.inputs['Rotation'].default_value = (0, 0, 0.785)
    L(mp.outputs[0], rt.inputs[0])
    fr = N('ShaderNodeVectorMath', operation='FRACTION')
    L(rt.outputs[0], fr.inputs[0])
    sb = N('ShaderNodeVectorMath', operation='SUBTRACT')
    sb.inputs[1].default_value = (0.5, 0.5, 0)
    L(fr.outputs[0], sb.inputs[0])
    xy = N('ShaderNodeSeparateXYZ')
    L(sb.outputs[0], xy.inputs[0])
    r = ma('SQRT', ma('ADD', ma('MULTIPLY', xy.outputs[0], xy.outputs[0]), ma('MULTIPLY', xy.outputs[1], xy.outputs[1])))
    lit = ma('GREATER_THAN', ma('ADD', lum, ma('MULTIPLY', ma('SUBTRACT', r, 0.5), dots)), 0.34)
    mx = N('ShaderNodeMix', data_type='RGBA')
    L(lit, mx.inputs[0])
    mx.inputs[6].default_value = (*lin(shade), 1)
    if base == 'Col':
        a = N('ShaderNodeVertexColor', layer_name='Col')
        L(a.outputs[0], mx.inputs[7])
        k = N('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
        k.inputs[0].default_value = 1
        L(a.outputs[0], k.inputs[6])
        k.inputs[7].default_value = (0.5, 0.36, 0.62, 1)
        L(k.outputs[2], mx.inputs[6])
    else:
        mx.inputs[7].default_value = (*lin(base), 1)
    e = N('ShaderNodeEmission')
    L(mx.outputs[2], e.inputs[0])
    o = N('ShaderNodeOutputMaterial')
    L(e.outputs[0], o.inputs[0])
    MATS[name] = m
    return m


def flat(name, c, cull=False):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree.nodes
    n.clear()
    e = n.new('ShaderNodeEmission')
    e.inputs[0].default_value = (*lin(c), 1)
    o = n.new('ShaderNodeOutputMaterial')
    m.node_tree.links.new(e.outputs[0], o.inputs[0])
    m.use_backface_culling = cull
    m.use_backface_culling_shadow = cull
    MATS[name] = m
    return m


def painted(name, *a, **k):
    return toon(name, 'Col', '#000000', 0.0 if name != 'Ipaint' else 0.2)


FLAT = {'eye', 'iris', 'gl', 'lid', 'brow', 'mouth', 'teeth', 'ton', 'stripe', 'lash', 'shade', 'str', 'plec', 'paintd', 'needle'}


def ink(coll):
    I = flat('Ink', '#120b1e', True)
    for o in coll.objects:
        n = o.name.split('.')[0]
        if o.type != 'MESH' or n[:3] == 'str' and n != 'strap' or n in FLAT:
            continue
        o.data.materials.append(I)
        m = o.modifiers.new('ink', 'SOLIDIFY')
        m.thickness = (
            0.0052 if n[:2] == 'gk' else 0.0042 if n[0] == 'g' or n == 'strap' else 0.0055 if n in ('handL', 'handR', 'fist', 'open') else 0.0068
        )
        m.offset = 1
        m.use_flip_normals = True
        m.material_offset = len(o.data.materials) - 1
        m.use_rim = False
