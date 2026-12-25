/**
 * Lays a sticker on a figure's surface: from the point it is stuck on, the surface is unrolled
 * triangle by triangle into a flat sheet, and the triangles on that sheet are the sticker. Drawn
 * with their places on the sheet, a flat picture bends round a sleeve or a drum as paper would, and
 * riding the same joints it moves with them.
 */
import type { Figure } from './figure';

/** Where a sticker sits: the triangle, the point in it (metres, at rest), and the sticker's half size. */
export type Spot = readonly [tri: number, x: number, y: number, z: number, half: number];

export interface Surface {
  /** For each corner of each triangle the place it stands on: vertices split by colour or normal are one. */
  corner: Uint32Array;
  /** Places, metres. */
  at: Float32Array;
  /** For each place the triangles round it, from `first[place]` to `first[place + 1]`. */
  first: Uint32Array;
  around: Uint32Array;
  /** For each vertex its place. */
  place: Uint32Array;
}

/** A figure's surface with its split vertices joined up again. */
export function surfaceOf(f: Pick<Figure, 'position' | 'index' | 'min' | 'size' | 'verts' | 'tris'>): Surface {
  const places = new Map<number, number>();
  const place = new Uint32Array(f.verts);
  const at: number[] = [];
  for (let i = 0; i < f.verts; i++) {
    const [x, y, z] = f.position.subarray(i * 4, i * 4 + 3);
    const key = x + y * 65536 + z * 65536 * 65536;
    let p = places.get(key);
    if (p === undefined) {
      places.set(key, (p = places.size));
      [x, y, z].forEach((v, a) => at.push(f.min[a] + (v / 65535) * f.size[a]));
    }
    place[i] = p;
  }
  const corner = Uint32Array.from(f.index, (i) => place[i]);
  const first = new Uint32Array(places.size + 1);
  for (const p of corner) first[p + 1]++;
  for (let p = 0; p < places.size; p++) first[p + 1] += first[p];
  const next = first.slice();
  const around = new Uint32Array(corner.length);
  corner.forEach((p, i) => (around[next[p]++] = (i / 3) | 0));
  return { corner, at: Float32Array.from(at), first, around, place };
}

/** The surface round a spot laid flat. */
export interface Sheet {
  /** For each place where it is on the sheet: x right, y up, metres from the spot. */
  sheet: Float32Array;
  /** The triangles on it. */
  tris: number[];
}

/** How far a point is from the line between two others, the point being 0, 0. */
function passes(ax: number, ay: number, bx: number, by: number) {
  const [dx, dy] = [bx - ax, by - ay];
  const k = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + dx * k, ay + dy * k);
}

/** Unrolls the surface round a spot: all of it that lies within `reach` metres. */
export function layFlat({ corner, at, first, around }: Surface, [tri, sx, sy, sz]: Spot, reach: number): Sheet {
  const n = first.length - 1;
  const sheet = new Float32Array(n * 2);
  const placed = new Uint8Array(n);
  const spot = [sx, sy, sz];
  const p3 = (p: number) => at.subarray(p * 3, p * 3 + 3);
  const gap = (a: number, b: number) => Math.hypot(at[a * 3] - at[b * 3], at[a * 3 + 1] - at[b * 3 + 1], at[a * 3 + 2] - at[b * 3 + 2]);

  // The triangle the spot is on lies flat: up is up as the figure stands, seen from outside.
  const [a, b, c] = corner.subarray(tri * 3, tri * 3 + 3);
  const [A, B, C] = [p3(a), p3(b), p3(c)];
  const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
  const v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
  const nz = unit(cross(u, v));
  // On something level (a drum's skin from above) up is away from whoever looks at it.
  const right = unit(cross(Math.abs(nz[1]) > 0.95 ? [0, 0, -1] : [0, 1, 0], nz));
  const top = cross(nz, right);
  for (const p of [a, b, c]) {
    const d = [0, 1, 2].map((i) => at[p * 3 + i] - spot[i]);
    sheet[p * 2] = d[0] * right[0] + d[1] * right[1] + d[2] * right[2];
    sheet[p * 2 + 1] = d[0] * top[0] + d[1] * top[1] + d[2] * top[2];
    placed[p] = 1;
  }

  // From there it goes on over the edge nearest to the spot, again and again: the triangle on the
  // other side is folded down into the sheet. `open` is a heap of those edges.
  const seen = new Set<number>([tri]);
  const open: [d: number, p: number, q: number][] = [];
  const push = (p: number, q: number) => {
    const d = passes(sheet[p * 2], sheet[p * 2 + 1], sheet[q * 2], sheet[q * 2 + 1]);
    if (d > reach) return;
    let i = open.push([d, p, q]) - 1;
    for (; i && open[(i - 1) >> 1][0] > d; i = (i - 1) >> 1) open[i] = open[(i - 1) >> 1];
    open[i] = [d, p, q];
  };
  const pop = () => {
    const out = open[0];
    const last = open.pop()!;
    if (!open.length) return out;
    let i = 0;
    for (let k = 1; k < open.length; k = i * 2 + 1) {
      if (k + 1 < open.length && open[k + 1][0] < open[k][0]) k++;
      if (open[k][0] >= last[0]) break;
      open[i] = open[k];
      i = k;
    }
    open[i] = last;
    return out;
  };
  push(a, b);
  push(b, c);
  push(c, a);
  while (open.length) {
    const [, p, q] = pop();
    for (let i = first[p]; i < first[p + 1]; i++) {
      const t = around[i];
      const k = [0, 1, 2].find((j) => corner[t * 3 + j] === q && corner[t * 3 + ((j + 1) % 3)] === p);
      if (k === undefined || seen.has(t)) continue;
      seen.add(t);
      const o = corner[t * 3 + ((k + 2) % 3)];
      if (!placed[o]) {
        const base = gap(p, q) || 1e-9;
        const along = (gap(q, o) ** 2 + base * base - gap(p, o) ** 2) / (2 * base);
        const out = Math.sqrt(Math.max(0, gap(q, o) ** 2 - along * along));
        const ex = (sheet[p * 2] - sheet[q * 2]) / base;
        const ey = (sheet[p * 2 + 1] - sheet[q * 2 + 1]) / base;
        sheet[o * 2] = sheet[q * 2] + ex * along - ey * out;
        sheet[o * 2 + 1] = sheet[q * 2 + 1] + ey * along + ex * out;
        placed[o] = 1;
      }
      // Its other two edges, as it runs round them.
      push(p, o);
      push(o, q);
    }
  }
  // Round the back of a sleeve the sheet meets itself: a triangle there has its corners on either
  // side of the sheet, far more apart than they are. And where the surface curves both ways, the
  // sheet can fold back over itself further out: nothing on it can be nearer than straight through the air.
  const holds = (p: number) =>
    Math.hypot(sheet[p * 2], sheet[p * 2 + 1]) > Math.hypot(at[p * 3] - sx, at[p * 3 + 1] - sy, at[p * 3 + 2] - sz) * 0.9 - 0.004;
  const tris = [...seen].filter((t) =>
    [0, 1, 2].every((k) => {
      const p = corner[t * 3 + k];
      const q = corner[t * 3 + ((k + 1) % 3)];
      if (!holds(p)) return false;
      const flat = Math.hypot(sheet[p * 2] - sheet[q * 2], sheet[p * 2 + 1] - sheet[q * 2 + 1]);
      return Math.abs(flat - gap(p, q)) < 0.004 + gap(p, q) * 0.4;
    }),
  );
  return { sheet, tris };
}

const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: number[]) => v.map((x) => x / (Math.hypot(...v) || 1));
