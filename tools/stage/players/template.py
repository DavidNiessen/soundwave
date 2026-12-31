"""
Makes a Blender file to start a character of your own from: a simple figure on every part, rigged,
playing a loop, with its materials named the way export_figure.py reads them.

    blender -b --factory-startup -P tools/stage/players/template.py -- my-character.blend

Change its shapes and colours, or put meshes of your own on its bones. The hands and feet are pulled
to the bones `grip_l`, `grip_r`, `step_l` and `step_r`: move those, not the arms and legs.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector as V

PARTS = ('vocals', 'lead', 'bass', 'drums')
FRAMES_PER_BEAT = 12
MATERIALS = {
    'Skin [skin]': '#f2a65a', 'Shirt [top]': '#3a6df0', 'Trousers [bottom]': '#2b2f45', 'Shoes': '#f4f1ea', 'Cap': '#ff5c7a',
    'Eyes [flat]': '#1c1830', 'Paint [finish]': '#ffd23f', 'Wood [instrument]': '#7a4a2b', 'Metal [instrument]': '#c9ced8',
    'Strings [instrument]': '#f0f0f0', 'Drum skin [instrument]': '#f7f3e8', 'Dark [instrument]': '#24212f',
}


def linear(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def material(name):
    m = bpy.data.materials.get(name)
    if not m:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        colour = linear(MATERIALS[name])
        next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = colour
        m.diffuse_color = colour
        if name.startswith('Strings'):
            m['outline'] = 0.0
    return m


class Part:
    """One scene: a figure and what it plays."""

    def __init__(self, name):
        self.scene = bpy.data.scenes.new(name)
        self.beats = 8 if name == 'vocals' else 4
        s = self.scene
        s['beats'] = self.beats
        s.render.fps = 24
        s.frame_start, s.frame_end = 1, self.beats * FRAMES_PER_BEAT
        self.arm = bpy.data.objects.new(name + ' rig', bpy.data.armatures.new(name + ' rig'))
        s.collection.objects.link(self.arm)
        self.arm.show_in_front = True

    def mesh(self, name, bone, mat, build, smooth=True):
        """A piece that hangs on one bone. `build` fills a bmesh, in the scene's own place."""
        bm = bmesh.new()
        build(bm)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(material(mat))
        me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons))
        o = bpy.data.objects.new(name, me)
        self.scene.collection.objects.link(o)
        o.vertex_groups.new(name=bone).add(range(len(me.vertices)), 1, 'REPLACE')
        o.parent = self.arm
        o.modifiers.new('Armature', 'ARMATURE').object = self.arm
        return o

    def ball(self, name, bone, mat, at, r):
        r = V(r) if hasattr(r, '__len__') else V((r, r, r))
        self.mesh(name, bone, mat, lambda bm: bmesh.ops.create_uvsphere(
            bm, u_segments=28, v_segments=16, radius=1, matrix=Matrix.Translation(at) @ Matrix.Diagonal(r).to_4x4()))

    def rod(self, name, bone, mat, a, b, ra, rb=None, sides=20, smooth=True):
        """From a to b, round at both ends unless `smooth` is off."""
        a, b, rb = V(a), V(b), ra if rb is None else rb
        way = (b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4()

        def build(bm):
            bmesh.ops.create_cone(bm, cap_ends=not smooth, segments=sides, radius1=ra, radius2=rb, depth=(b - a).length,
                                  matrix=Matrix.Translation((a + b) / 2) @ way)
            if smooth:
                for p, r in ((a, ra), (b, rb)):
                    bmesh.ops.create_uvsphere(bm, u_segments=sides, v_segments=12, radius=r, matrix=Matrix.Translation(p) @ way)
        self.mesh(name, bone, mat, build, smooth)

    def block(self, name, bone, mat, at, size, turn=None):
        def build(bm):
            bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(at) @ (turn or Matrix()) @ Matrix.Diagonal(size).to_4x4())
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(size) * 0.25, segments=2, affect='EDGES', profile=0.5)
        self.mesh(name, bone, mat, build, False)

    def bones(self, places):
        """name: (head, tail, parent, whether meshes hang on it)."""
        bpy.context.window.scene = self.scene
        bpy.context.view_layer.objects.active = self.arm
        bpy.ops.object.mode_set(mode='EDIT')
        edit = self.arm.data.edit_bones
        for name, (a, b, parent, deform) in places.items():
            e = edit.new(name)
            e.head, e.tail, e.use_deform = a, b, deform
            if parent:
                e.parent = edit[parent]
        bpy.ops.object.mode_set(mode='OBJECT')
        for p in self.arm.pose.bones:
            p.rotation_mode = 'XYZ'

    def pull(self, bone, target):
        c = self.arm.pose.bones[bone].constraints.new('IK')
        c.target, c.subtarget, c.chain_count = self.arm, target, 2

    def move(self, bone, way, steps_per_beat=2):
        """Keys for one bone: `way(beat)` gives its place (sideways, up, forward: metres) and turn (degrees)."""
        p = self.arm.pose.bones[bone]
        for i in range(self.beats * steps_per_beat + 1):
            at, turn = way(i / steps_per_beat)
            f = 1 + i * FRAMES_PER_BEAT / steps_per_beat
            p.location = at
            p.rotation_euler = [math.radians(d) for d in turn]
            p.keyframe_insert('location', frame=f)
            p.keyframe_insert('rotation_euler', frame=f)


UP = V((0, 0, 0.1))


def make(name):
    s = Part(name)
    sit = name == 'drums'
    low = -0.27 if sit else 0.0
    H = V((0, 0, 0.86 + low))

    def up(x, y, z):
        return V((x, y, z + low))

    grip = {
        'vocals': {'l': up(0.5, -0.22, 1.35), 'r': up(-0.1, -0.26, 1.42)},
        'lead': {'l': V((0.47, -0.25, 1.2)), 'r': V((-0.17, -0.25, 0.99))},
        'bass': {'l': V((0.53, -0.25, 1.22)), 'r': V((-0.17, -0.25, 0.99))},
        'drums': {'l': V((0.16, -0.42, 0.86)), 'r': V((-0.32, -0.42, 0.9))},
    }[name]
    hold = {'vocals': {'l': 'chest', 'r': 'head'}, 'drums': {'l': 'root', 'r': 'root'}}.get(name, {'l': 'gear', 'r': 'gear'})
    places = {
        'root': (V((0, 0, 0)), V((0, 0, 0.1)), None, True),
        'hips': (H, up(0, 0, 0.98), 'root', True),
        'spine': (up(0, 0, 0.98), up(0, 0, 1.12), 'hips', True),
        'chest': (up(0, 0, 1.12), up(0, 0, 1.42), 'spine', True),
        'head': (up(0, 0, 1.45), up(0, 0, 1.78), 'chest', True),
        'gear': (up(0, -0.2, 1.05), up(0, -0.2, 1.15), 'chest', True),
    }
    for side, k in (('l', 1), ('r', -1)):
        ankle = V((k * 0.2, -0.42, 0.09)) if sit else V((k * 0.14, 0, 0.09))
        knee = V((k * 0.19, -0.4, 0.5)) if sit else V((k * 0.125, -0.03, 0.47))
        places |= {
            'uarm_' + side: (up(k * 0.2, 0, 1.36), up(k * 0.33, 0.04, 1.13), 'chest', True),
            'larm_' + side: (up(k * 0.33, 0.04, 1.13), up(k * 0.38, -0.1, 0.92), 'uarm_' + side, True),
            'hand_' + side: (up(k * 0.38, -0.1, 0.92), up(k * 0.4, -0.15, 0.85), 'larm_' + side, True),
            'thigh_' + side: (H + V((k * 0.1, 0, 0)), knee, 'hips', True),
            'shin_' + side: (knee, ankle, 'thigh_' + side, True),
            # what the hands and feet are pulled to: nothing hangs on these
            'grip_' + side: (grip[side], grip[side] + UP, hold[side], False),
            'step_' + side: (ankle, ankle + UP, 'root', False),
            # on its step and not on the shin, so the shoe stays level while the leg bends
            'foot_' + side: (ankle, ankle + V((0, -0.14, -0.05)), 'step_' + side, True),
        }
    if sit:
        places['ride'] = (V((-0.55, -0.6, 1.18)), V((-0.55, -0.6, 1.28)), 'root', True)
    s.bones(places)
    J = {b: (a, t) for b, (a, t, _, _) in places.items()}
    for side in 'lr':
        s.pull('larm_' + side, 'grip_' + side)
        s.pull('shin_' + side, 'step_' + side)

    # ---- the figure
    s.ball('Hips', 'hips', 'Trousers [bottom]', H, (0.17, 0.125, 0.12))
    s.ball('Belly', 'spine', 'Shirt [top]', up(0, 0, 1.03), (0.165, 0.12, 0.13))
    s.ball('Chest', 'chest', 'Shirt [top]', up(0, 0, 1.24), (0.2, 0.13, 0.2))
    s.rod('Neck', 'chest', 'Skin [skin]', up(0, 0, 1.38), up(0, 0, 1.5), 0.055)
    s.ball('Head', 'head', 'Skin [skin]', up(0, -0.01, 1.63), (0.15, 0.15, 0.17))
    s.ball('Cap', 'head', 'Cap', up(0, 0.005, 1.695), (0.162, 0.162, 0.125))
    s.ball('Peak', 'head', 'Cap', up(0, -0.17, 1.7), (0.11, 0.1, 0.018))
    for k in (1, -1):
        s.ball('Eye', 'head', 'Eyes [flat]', up(k * 0.055, -0.155, 1.625), (0.017, 0.012, 0.027))
    s.rod('Mouth', 'head', 'Eyes [flat]', up(-0.035, -0.153, 1.555), up(0.035, -0.153, 1.555), 0.007)
    for side in 'lr':
        a, e = J['uarm_' + side]
        w = J['larm_' + side][1]
        s.rod('Sleeve', 'uarm_' + side, 'Shirt [top]', a, a.lerp(e, 0.75), 0.068, 0.062)
        s.rod('Upper arm', 'uarm_' + side, 'Skin [skin]', a, e, 0.05, 0.045)
        s.rod('Forearm', 'larm_' + side, 'Skin [skin]', e, w, 0.045, 0.036)
        s.ball('Hand', 'hand_' + side, 'Skin [skin]', w.lerp(J['hand_' + side][1], 0.35), 0.055)
        h, n = J['thigh_' + side]
        f = J['shin_' + side][1]
        s.rod('Thigh', 'thigh_' + side, 'Trousers [bottom]', h, n, 0.088, 0.068)
        s.rod('Shin', 'shin_' + side, 'Trousers [bottom]', n, f, 0.066, 0.06)
        s.ball('Shoe', 'foot_' + side, 'Shoes', f + V((0, -0.05, -0.03)), (0.062, 0.13, 0.06))

    # ---- what it plays, and how it moves
    def beat(b):
        """1 on the beat, 0 half way to the next."""
        return 0.5 + 0.5 * math.cos(2 * math.pi * b)

    def sway(b):
        return math.sin(2 * math.pi * b / 4)

    s.move('hips', lambda b: ((0.03 * sway(b) * (not sit), -(0.008 if sit else 0.035) * beat(b), 0), (0, 0, 0)))
    s.move('chest', lambda b: ((0, 0, 0), (4 * beat(b), 3 * sway(b), 0)))
    s.move('head', lambda b: ((0, 0, 0), (7 * beat(b) if name != 'vocals' else 2 * sway(b), 5 * sway(b), 0)))
    if name == 'vocals':
        m = grip['r'] + V((0, -0.005, 0.03))
        s.rod('Microphone', 'head', 'Dark [instrument]', m + V((0, -0.05, -0.12)), m + V((0, 0.02, 0.05)), 0.016, 0.022)
        s.ball('Microphone head', 'head', 'Metal [instrument]', m + V((0, 0.035, 0.085)), 0.042)
        s.move('grip_l', lambda b: ((0.04 * sway(b), 0.09 * (1 - beat(b)), 0), (0, 0, 0)))
    elif name in ('lead', 'bass'):
        bass = name == 'bass'
        # along the neck, and square to the strings
        a, b_ = V((-0.2, -0.2, 0.97)), grip['l'] + V((0, 0.05, 0))
        way = (b_ - a).normalized()
        turn = Matrix((way, V((0, 1, 0)).cross(way) * -1, V((0, 1, 0)))).transposed().to_4x4()
        end = a + way * (0.98 if bass else 0.84)
        s.ball('Body, low', 'gear', 'Paint [finish]', a - way * 0.06, (0.19, 0.03, 0.17))
        s.ball('Body, high', 'gear', 'Paint [finish]', a + way * 0.13, (0.14, 0.03, 0.14))
        s.block('Neck', 'gear', 'Wood [instrument]', (a + way * 0.12 + end) / 2 + V((0, -0.025, 0)), ((end - a).length - 0.12, 0.05, 0.026), turn)
        s.block('Headstock', 'gear', 'Paint [finish]', end + way * 0.07 + V((0, -0.02, 0)), (0.17, 0.085, 0.024), turn)
        s.block('Pickup', 'gear', 'Dark [instrument]', a + way * 0.03 + V((0, -0.036, 0)), (0.05, 0.09, 0.02), turn)
        across = turn.to_3x3().col[1]
        count = 4 if bass else 6
        for i in range(count):
            o = across * (i - (count - 1) / 2) * 0.036 / (count - 1) + V((0, -0.05, 0))
            s.rod('String', 'gear', 'Strings [instrument]', a - way * 0.1 + o, end + o, 0.0016, sides=5, smooth=False)
        riff = (0.0, -0.06, -0.12, -0.04)
        s.move('grip_l', lambda b: (tuple(riff[int(b) % 4] * x for x in (way.x, way.z, 0)), (0, 0, 0)), 1)
        # down on the beat, up half way to the next
        s.move('grip_r', lambda b: ((0, (0.012 if bass else 0.035) * math.cos(4 * math.pi * b), 0), (0, 0, 0)), 4)
    else:
        def drum(what, at, r, deep, axis, skin=True):
            at, axis = V(at), V(axis).normalized()
            s.rod(what, 'root', 'Paint [finish]', at - axis * deep / 2, at + axis * deep / 2, r, sides=36, smooth=False)
            for k in (-1, 1):
                s.rod(what + ' hoop', 'root', 'Metal [instrument]', at + axis * k * (deep / 2 - 0.012), at + axis * k * (deep / 2 + 0.012), r + 0.012,
                      sides=36, smooth=False)
                s.rod(what + ' skin', 'root', 'Drum skin [instrument]', at + axis * k * deep / 2, at + axis * k * (deep / 2 + 0.014), r - 0.008,
                      sides=36, smooth=False)
        drum('Kick', (0, -0.86, 0.28), 0.27, 0.36, (0, -1, 0))
        drum('Snare', (0.2, -0.56, 0.66), 0.16, 0.13, (0, 0.15, 1))
        drum('Floor tom', (-0.55, -0.42, 0.42), 0.2, 0.36, (0, 0, 1))
        drum('Tom', (-0.14, -0.86, 0.82), 0.14, 0.18, (0, 0.35, 1))
        s.rod('Snare stand', 'root', 'Metal [instrument]', (0.2, -0.56, 0), (0.2, -0.56, 0.6), 0.014)
        s.rod('Cymbal stand', 'root', 'Metal [instrument]', (-0.55, -0.68, 0), (-0.55, -0.68, 1.18), 0.012)
        s.ball('Cymbal', 'ride', 'Metal [instrument]', (-0.55, -0.68, 1.19), (0.22, 0.22, 0.012))
        s.ball('Stool', 'root', 'Dark [instrument]', (0, 0.02, 0.43), (0.19, 0.19, 0.055))
        s.rod('Stool leg', 'root', 'Metal [instrument]', (0, 0.02, 0), (0, 0.02, 0.4), 0.025)
        for side in 'lr':
            w = J['hand_' + side][0]
            s.rod('Stick', 'hand_' + side, 'Wood [instrument]', w, w + (w - J['larm_' + side][0]).normalized() * 0.36, 0.008, 0.006)
        # the left hand on two and four, the right on every beat
        s.move('grip_l', lambda b: ((0, 0.0 if b % 2 == 1 else 0.14, 0), (0, 0, 0)))
        s.move('grip_r', lambda b: ((0, 0.16 * (1 - beat(b)), 0), (0, 0, 0)))
        s.move('ride', lambda b: ((0, 0, 0), (5 * math.cos(math.pi * 2 * b), 0, 0)))


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    path = os.path.abspath(argv[0] if argv else 'character.blend')
    if os.path.exists(path):
        # someone's work may be in it
        print('%s is there already: choose another name.' % path)
        return 1
    first = bpy.data.scenes[0]
    for p in PARTS:
        make(p)
    bpy.data.scenes.remove(first)
    bpy.context.window.scene = bpy.data.scenes['lead']
    bpy.ops.wm.save_as_mainfile(filepath=path)
    print('made ' + path)
    return 0


try:
    code = main()
except Exception:
    import traceback
    traceback.print_exc()
    code = 1
sys.exit(code)
