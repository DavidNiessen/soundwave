"""
Writes the .figure files of a character of your own from its Blender file, for a server that adds
characters to the game (docs/server-characters.md; template.py makes a file to start from).

    blender -b my-character.blend -P tools/stage/players/export_figure.py -- [--name zed] [--out folder]

One scene for each part, named vocals, lead, bass or drums. In a scene:

- One armature, and only its bones move. Meshes hang on it by their vertex groups or are parented to
  a bone. Facing -Y, feet on z = 0, metres.
- The loop is the scene's frame range, four beats long (eight for vocals), or as many as the scene's
  custom property `beats` says. The frame after the last one is the first again.
- A material is one colour (its Base Color), and its name says what it is: [skin], [flat] (a drawing
  on a face: no shading, no outline), [instrument], and what the player's own colours replace: [top],
  [bottom], [finish] (an instrument's paint). Anything else is cloth. A material's custom property
  `outline` is how thick its outline is, in millimetres.
"""
import argparse
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Matrix  # noqa: E402

from figure_file import hexa, save  # noqa: E402

PARTS = ('vocals', 'lead', 'bass', 'drums')
# The joints every figure has, in this order (as in build_players.py), so places for stickers can be
# found by them. Bones of these names are matched to them; other bones come after.
JOINTS = ['root', 'hips', 'spine', 'chest', 'head', 'uarm_l', 'larm_l', 'hand_l', 'uarm_r', 'larm_r', 'hand_r',
          'thigh_l', 'shin_l', 'foot_l', 'thigh_r', 'shin_r', 'foot_r', 'gear', 'tail', 'ride']
FRAMES_PER_BEAT = 12
CLOTH, SKIN, FLAT, INSTRUMENT = 0, 1, 2, 3
# What a server takes at most: FIGURE_LIMITS and FIGURE_MAX in packages/core/src/players/figure.ts.
MOST = {'vertices': 40_000, 'triangles': 60_000, 'joints': 32, 'colours': 48, 'KB': 1024}
# Blender to three.js: (x, y, z) -> (x, z, -y)
C = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))


class Wrong(Exception):
    """Something in the file has to be changed first; its text says what."""


def note(text):
    print('  note: ' + text)


def colour_of(m):
    """A material's one colour, as '#rrggbb'."""
    for node in m.node_tree.nodes if m.node_tree else ():
        if node.type == 'BSDF_PRINCIPLED':
            base = node.inputs['Base Color']
            if base.is_linked:
                note('"%s" has a picture or nodes for its colour: a figure has plain colours, so its viewport colour is used.' % m.name)
                break
            return hexa(base.default_value)
    return hexa(m.diffuse_color)


def swatch_of(m):
    """A material as the figure's palette has it: colour, kind, outline (tenths of a millimetre), slot."""
    tags = set(re.findall(r'\[(\w+)\]', m.name.lower()))
    kind, slot = CLOTH, None
    if 'skin' in tags:
        kind = SKIN
    elif 'flat' in tags:
        kind = FLAT
    elif tags & {'instrument', 'finish'}:
        kind = INSTRUMENT
    for s in ('top', 'bottom', 'finish'):
        if s in tags:
            slot = s
    usual = {CLOTH: 6.8, SKIN: 6.8, FLAT: 0, INSTRUMENT: 4.2}[kind]
    ink = max(0, min(500, round(float(m.get('outline', usual)) * 10)))
    return [colour_of(m), kind, ink] + ([slot] if slot else [])


def weights_of(o, me, at):
    """Every vertex's weight on every joint."""
    W = np.zeros((len(me.vertices), len(at)))
    if o.parent_type == 'BONE' and o.parent_bone:
        W[:, at[o.parent_bone]] = 1
        return W
    names = {g.index: at[g.name] for g in o.vertex_groups if g.name in at}
    for i, v in enumerate(me.vertices):
        for g in v.groups:
            if g.group in names:
                W[i, names[g.group]] += g.weight
    loose = W.sum(1) < 1e-4
    if loose.any():
        note('%d of the %d vertices of "%s" hang on no bone: they stay where they are.' % (loose.sum(), len(W), o.name))
        W[loose, 0] = 1
    return W / W.sum(1)[:, None]


def export(scene, part, path):
    bpy.context.window.scene = scene
    layer = bpy.context.view_layer
    arms = [o for o in scene.objects if o.type == 'ARMATURE']
    if len(arms) != 1:
        raise Wrong('needs exactly one armature, and has %d.' % len(arms))
    arm = arms[0]
    meshes = [o for o in scene.objects if o.type == 'MESH' and not o.hide_render]
    if not meshes:
        raise Wrong('has no mesh that is shown in renders.')
    held = {o.parent_bone for o in meshes if o.parent == arm and o.parent_type == 'BONE'}
    bones = [b.name for b in arm.data.bones if b.use_deform or b.name in held]
    joints = JOINTS + [b for b in bones if b not in JOINTS]
    if len(joints) > MOST['joints']:
        raise Wrong('has %d bones besides the usual ones, and can have %d: %s' % (
            len(joints) - len(JOINTS), MOST['joints'] - len(JOINTS), ', '.join(joints[len(JOINTS):])))
    at = {j: i for i, j in enumerate(joints)}

    # The figure at rest: every mesh with its modifiers, but not yet bent.
    was = arm.data.pose_position
    arm.data.pose_position = 'REST'
    scene.frame_set(scene.frame_start)
    layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    P, N, W, col, tri = [], [], [], [], []
    palette, finish = [], None
    for o in meshes:
        seen = o.evaluated_get(dg)
        me = bpy.data.meshes.new_from_object(seen, preserve_all_data_layers=True, depsgraph=dg)
        if not len(me.polygons):
            continue
        place = C @ seen.matrix_world
        turn = place.to_3x3().inverted().transposed()
        weights = weights_of(o, me, at)
        materials = [s.material for s in o.material_slots]
        if not materials or not all(materials):
            raise Wrong('"%s" has no material: its material is its colour.' % o.name)
        swatches = []
        for m in materials:
            s = swatch_of(m)
            if s not in palette:
                palette.append(s)
            swatches.append(palette.index(s))
            if s[3:] == ['finish'] and not finish:
                finish = s[0]
        me.calc_loop_triangles()
        normals = me.corner_normals
        flip = place.determinant() < 0
        remap = {}
        for t in me.loop_triangles:
            c = swatches[min(t.material_index, len(swatches) - 1)]
            ids = []
            for v, corner in zip(t.vertices, t.loops):
                n = (turn @ normals[corner].vector).normalized()
                # one vertex for each side of a hard edge or a border between colours
                key = (v, c, round(n.x, 2), round(n.y, 2), round(n.z, 2))
                i = remap.get(key)
                if i is None:
                    i = remap[key] = len(P)
                    P.append(place @ me.vertices[v].co)
                    N.append(n)
                    W.append(weights[v])
                    col.append(c)
                ids.append(i)
            tri.append(ids[::-1] if flip else ids)
        bpy.data.meshes.remove(me)
    rest = C @ arm.evaluated_get(dg).matrix_world
    arm.data.pose_position = was
    for what, have in (('vertices', len(P)), ('triangles', len(tri)), ('colours', len(palette))):
        if have > MOST[what]:
            raise Wrong('has %d %s, and can have %d.%s' % (
                have, what, MOST[what], '' if what == 'colours' else ' A Decimate modifier on the largest meshes helps.'))

    # The loop: where each bone takes the figure's points, frame by frame.
    beats = int(scene.get('beats', 8 if part == 'vocals' else 4))
    if not 1 <= beats <= 16:
        raise Wrong('has a loop of %d beats, and it can be 1 to 16.' % beats)
    n = beats * FRAMES_PER_BEAT
    length = scene.frame_end + 1 - scene.frame_start
    rows = np.zeros((n, len(joints), 12))
    rows[:] = np.eye(4)[:3].reshape(-1)
    back = {b: (rest @ arm.data.bones[b].matrix_local).inverted() for b in bones}
    for i in range(n):
        f = scene.frame_start + i * length / n
        scene.frame_set(int(f), subframe=f - int(f))
        now = arm.evaluated_get(bpy.context.evaluated_depsgraph_get())
        for b in bones:
            rows[i, at[b]] = np.array(C @ now.matrix_world @ now.pose.bones[b].matrix @ back[b])[:3].reshape(-1)
    P = np.array(P)
    lo, hi = P.min(0), P.max(0)
    if hi[1] - lo[1] > 3 or hi[1] < 0.5:
        note('it is %.2f m high: a player on the stage is about 1.8 m.' % (hi[1] - lo[1]))
    head = dict(id=os.path.basename(path).rsplit('-', 1)[0], part=part, beats=beats, palette=palette, finish=finish or '#8f8f98')
    verts, tris, size = save(path, head, (P, np.array(N), np.array(W), np.array(col), np.array(tri)), rows)
    if size > MOST['KB'] * 1024:
        raise Wrong('makes a file of %d KB, and it can be %d KB.' % (size // 1024, MOST['KB']))
    print('%s: %d vertices, %d triangles, %d joints, %d colours, %d KB' % (path, verts, tris, len(joints), len(palette), size // 1024))


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    blend = bpy.data.filepath
    ap = argparse.ArgumentParser(prog='export_figure.py')
    ap.add_argument('--name', default=os.path.splitext(os.path.basename(blend))[0], help='what the files are called (the .blend\'s name)')
    ap.add_argument('--out', default=os.path.dirname(blend) or '.', help='the folder they go to (beside the .blend)')
    args = ap.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)
    scenes = [s for s in bpy.data.scenes if s.name in PARTS]
    if not scenes:
        raise Wrong('The file has no scene named %s.' % ', '.join(PARTS))
    bad = 0
    for s in scenes:
        try:
            export(s, s.name, os.path.join(args.out, '%s-%s.figure' % (args.name, s.name)))
        except Wrong as e:
            bad += 1
            print('The scene "%s" %s' % (s.name, e))
    return bad


try:
    code = main()
except Wrong as e:
    print(e)
    code = 1
except Exception:
    import traceback
    traceback.print_exc()
    code = 1
sys.exit(1 if code else 0)
