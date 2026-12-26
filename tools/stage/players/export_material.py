"""Blender companion authoring. Import the final .figure as a reference mesh,
unwrap without changing topology, bake shared maps, then call export()."""
import gzip
import hashlib
import json
import struct
import zlib
from pathlib import Path

import bpy
import numpy as np


def read(path):
    raw = Path(path).read_bytes()
    data = gzip.decompress(raw)
    end = 4 + struct.unpack_from('<I', data)[0]
    h = json.loads(data[4:end])
    n, t = h['verts'], h['tris']
    assert h['v'] == 1 and n <= 40000 and t <= 60000

    def columns(at, count):
        a = np.frombuffer(data, np.uint8, count * 6, at).reshape(3, 2, count).astype(int)
        return (a[:, 0] + 256 * a[:, 1]).cumsum(1).T % 65536

    p = columns(end, n) / 65535 * h['size'] + h['min']
    tri = columns(end + 15 * n, t)
    xy = np.frombuffer(data, np.int8, 2*n, end+6*n).reshape(2, n).T / 127
    z = 1 - abs(xy).sum(1)
    xy[z < 0] = ((1-abs(xy[:, ::-1])) * np.where(xy >= 0, 1, -1))[z < 0]
    normals = np.column_stack((xy, z))
    normals /= np.linalg.norm(normals, axis=1)[:, None]
    swatch = np.frombuffer(data, np.uint8, n, end+8*n)
    return h, hashlib.sha256(raw).hexdigest(), p, tri, normals, swatch


def reference(path):
    h, sha, p, tri, normals, swatch = read(path)
    mesh = bpy.data.meshes.new(h['part'])
    mesh.from_pydata(p.tolist(), [], tri.tolist())
    mesh.update()
    mesh.polygons.foreach_set('use_smooth', np.ones(len(tri), bool))
    mesh.normals_split_custom_set_from_vertices(normals.tolist())
    mesh.uv_layers.new(name='Atlas')
    obj = bpy.data.objects.new(h['part'], mesh)
    bpy.context.collection.objects.link(obj)
    obj['figure'] = sha
    for i, (colour, *_) in enumerate(h['palette']):
        mesh.materials.append(bpy.data.materials.new(str(i) + ' ' + colour))
    mesh.polygons.foreach_set('material_index', swatch[tri[:, 0]].astype(np.int32))
    return obj


def png(pixels):
    def block(tag, payload):
        return struct.pack('>I', len(payload)) + tag + payload + struct.pack('>I', zlib.crc32(tag + payload))
    size = len(pixels)
    assert size in (512, 1024) and pixels.shape == (size, size, 4) and pixels.dtype == np.uint8
    rows = b''.join(b'\0' + row.tobytes() for row in pixels)
    return (b'\x89PNG\r\n\x1a\n' + block(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
            + block(b'IDAT', zlib.compress(rows, 9)) + block(b'IEND', b''))


def export(output, roles, base, normal, surface):
    """Maps are uint8 RGBA arrays top row first. Roles are (path, reference object, type indices)."""
    body = bytearray()

    def append(data):
        info = dict(offset=len(body), length=len(data), hash=hashlib.sha256(data).hexdigest())
        body.extend(data)
        return info

    assert len(base) == len(normal) == len(surface)
    maps = [append(png(a)) for a in (base, normal, surface)]
    bindings = []
    for path, obj, types in roles:
        h, sha, p, tri, normals, _ = read(path)
        mesh = obj.data
        assert obj.mode == 'OBJECT' and obj['figure'] == sha and len(types) == len(h['palette'])
        assert len(mesh.polygons) == len(tri) and len(mesh.loops) == tri.size
        assert np.array_equal([loop.vertex_index for loop in mesh.loops], tri.ravel())
        assert np.allclose([v.co[:] for v in mesh.vertices], p, atol=1e-6)
        mesh.normals_split_custom_set_from_vertices(normals.tolist())
        mesh.calc_tangents(uvmap=mesh.uv_layers.active.name)
        uv = np.array([a.uv[:] for a in mesh.uv_layers.active.data])
        assert np.isfinite(uv).all() and uv.min() >= 0 and uv.max() <= 1
        tangents = np.array([(*a.tangent, a.bitangent_sign) for a in mesh.loops])
        assert np.isfinite(tangents).all()
        # A collapsed UV derivative can leave Mikk without a direction.
        length = np.linalg.norm(tangents[:, :3], axis=1)
        bad = length < 1e-6
        if bad.any():
            n = normals[tri.ravel()[bad]]
            axis = np.eye(3)[np.argmin(abs(n), axis=1)]
            tangents[bad, :3] = np.cross(n, axis)
        tangents[:, :3] /= np.linalg.norm(tangents[:, :3], axis=1)[:, None]
        assert (abs(tangents[:, 3]) == 1).all()
        packed = np.empty((tri.size, 8), np.uint8)
        packed[:, :4] = np.rint(uv * 65535).astype('<u2').view(np.uint8)
        packed[:, 4:] = np.rint(tangents * 127).astype(np.int8).view(np.uint8)
        count = len(set(zip(tri.ravel(), packed.view('<u8').ravel())))
        assert count <= 65535, count
        print(h['part'], count, 'render vertices')
        bindings.append(dict(part=h['part'], figure=sha, tris=len(tri), types=types, **append(packed.tobytes())))
    head = json.dumps(dict(v=1, encoding='png-rgba8', size=len(base), roles=bindings, maps=maps),
                      separators=(',', ':')).encode()
    assert len(head) <= 16384 and len(head) + 4 + len(body) <= 8 * 1024**2
    Path(output).write_bytes(struct.pack('<I', len(head)) + head + body)