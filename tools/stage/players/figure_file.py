"""
Writes a figure file (<id>-<part>.figure, gzip): a JSON head, then plain arrays, laid out so they
pack small. Used by build_players.py for the game's own players and by export_figure.py for anyone
else's. The reader is packages/core/src/players/figure.ts.
"""
import gzip
import json
import os
import struct

import numpy as np


def srgb(x):
    return 12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055


def hexa(c):
    return '#%02x%02x%02x' % tuple(max(0, min(255, round(srgb(max(0.0, min(1.0, v))) * 255))) for v in list(c)[:3])


def half(a):
    return np.asarray(a, dtype=np.float32).astype('<f2')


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


def save(path, about, arrays, rows):
    """
    `about` is the head but for the counts and the box. The arrays, in three.js's axes: place, normal,
    weight on every joint and swatch of each vertex, and the triangles. `rows`: frame x joint x 12.
    """
    P, N, W, col, tri = arrays
    order = spun(tri, len(P))
    inv = np.argsort(order)
    P, N, W, col, tri = P[inv], N[inv], W[inv], col[inv], order[tri]
    lo, hi = P.min(0), P.max(0)
    size = np.maximum(hi - lo, 1e-6)
    top = np.argsort(-W, axis=1)[:, :3]
    share = np.take_along_axis(W, top, 1)
    share = np.where(share < 0.02, 0, share)
    share = np.round(share / share.sum(1)[:, None] * 255).astype(int)
    share[:, 0] += 255 - share.sum(1)
    q = np.round((P - lo) / size * 65535).astype(int)
    head = {
        'v': 1, 'id': about['id'], 'part': about['part'], 'verts': len(P), 'tris': len(tri), 'joints': rows.shape[1],
        'frames': len(rows), 'beats': about['beats'],
        'min': [round(float(x), 5) for x in lo], 'size': [round(float(x), 5) for x in size],
        'palette': about['palette'], 'finish': about['finish'],
    }
    assert len(P) < 65536 and len(about['palette']) <= 48, (len(P), len(about['palette']))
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
