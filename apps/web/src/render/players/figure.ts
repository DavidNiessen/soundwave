import type { Part } from '@soundwave/core/chart/types';
import type { CharacterId } from '@soundwave/core/net/protocol';

/** What a colour of a figure's palette is on: it decides how the shader draws it. */
export const CLOTH = 0;
export const SKIN = 1;
/** A drawing on a face or a chest: flat, without shading or outline. */
export const FLAT = 2;
export const INSTRUMENT = 3;

/** What a player's own colours replace. */
export type Slot = 'top' | 'bottom' | 'finish';
/** Colour, kind (above), outline in tenths of a millimetre, and the slot it belongs to. */
export type Swatch = [colour: string, kind: number, ink: number, slot?: Slot];

interface Head {
  v: 1;
  id: string;
  part: Part;
  verts: number;
  tris: number;
  joints: number;
  frames: number;
  /** Length of the loop in beats. */
  beats: number;
  min: [number, number, number];
  size: [number, number, number];
  palette: Swatch[];
  /** The instrument's own paint: what the shades of the `finish` slot are measured against. */
  finish: string;
}

/** One character playing one part, as tools/stage/players/build_players.py wrote it. */
export interface Figure extends Head {
  /** Per vertex: place in the box (0..65535 on each axis), and normal and outline direction (octahedral). */
  position: Uint16Array;
  normal: Int8Array;
  outward: Int8Array;
  /** Three joints, then the swatch. */
  joints4: Uint8Array;
  weights: Uint8Array;
  index: Uint16Array;
  /** Per frame and joint a 3x4 matrix, row by row, in half floats. */
  anim: Uint16Array;
}

/** Reads a figure's bytes (already unpacked). Throws on anything that is not one. */
export function readFigure(buf: ArrayBuffer): Figure {
  const headLength = new DataView(buf).getUint32(0, true);
  if (headLength > buf.byteLength || headLength > 1 << 16) throw new Error('not a figure');
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headLength))) as Head;
  if (head.v !== 1) throw new Error(`figure version ${String(head.v)}`);
  const { verts: n, tris, joints, frames } = head;
  const bytes = new Uint8Array(buf);
  let at = 4 + headLength;
  if (bytes.length !== at + n * (6 + 2 + 1 + 6) + tris * 6 + joints * 12 * frames * 2) throw new Error('figure cut short');
  /** 16-bit values as differences from the one before: all their low bytes, then all their high ones. */
  const column = (count: number, put: (i: number, v: number) => void) => {
    let v = 0;
    for (let i = 0; i < count; i++) {
      v = (v + bytes[at + i] + (bytes[at + count + i] << 8)) & 0xffff;
      put(i, v);
    }
    at += count * 2;
  };
  const plane = (into: Uint8Array | Int8Array, step: number, offset: number) => {
    for (let i = 0; i < n; i++) into[i * step + offset] = bytes[at + i];
    at += n;
  };
  const position = new Uint16Array(n * 4);
  for (let a = 0; a < 3; a++) column(n, (i, v) => (position[i * 4 + a] = v));
  const normal = new Int8Array(n * 4);
  plane(normal, 4, 0);
  plane(normal, 4, 1);
  const joints4 = new Uint8Array(n * 4);
  plane(joints4, 4, 3);
  for (let a = 0; a < 3; a++) plane(joints4, 4, a);
  const weights = new Uint8Array(n * 4);
  for (let a = 0; a < 3; a++) plane(weights, 4, a);
  const index = new Uint16Array(tris * 3);
  for (let a = 0; a < 3; a++) column(tris, (i, v) => (index[i * 3 + a] = v));
  const anim = new Uint16Array(frames * joints * 12);
  column(anim.length, (i, v) => {
    const frame = i % frames;
    const rest = (i - frame) / frames;
    anim[frame * joints * 12 + rest] = v;
  });
  return { ...head, position, normal, outward: outwards(position, normal, n), joints4, weights, index, anim };
}

/**
 * The way each point of the outline is pushed. Where two colours or two pieces meet, a place has
 * several vertices with normals of their own: the outline must move them all the same way or it
 * tears. Only the two sides of a thin sheet (a drum's skin) part ways, or its back would be pushed
 * through its front.
 */
function outwards(position: Uint16Array, normal: Int8Array, n: number): Int8Array {
  const places = new Map<number, number[]>();
  const normals = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    normals.set(fromOcta(normal[i * 4] / 127, normal[i * 4 + 1] / 127), i * 3);
    const key = position[i * 4] + position[i * 4 + 1] * 65536 + position[i * 4 + 2] * 65536 * 65536;
    const at = places.get(key);
    if (at) at.push(i);
    else places.set(key, [i]);
  }
  const out = new Int8Array(n * 4);
  for (const same of places.values())
    for (const i of same) {
      const [a, b, c] = normals.subarray(i * 3, i * 3 + 3);
      let [x, y, z] = [0, 0, 0];
      for (const j of same) {
        const [d, e, f] = normals.subarray(j * 3, j * 3 + 3);
        if (a * d + b * e + c * f < -0.3) continue;
        x += d;
        y += e;
        z += f;
      }
      const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
      let u = x / l;
      let v = y / l;
      if (z < 0) [u, v] = [(1 - Math.abs(v)) * (u >= 0 ? 1 : -1), (1 - Math.abs(u)) * (v >= 0 ? 1 : -1)];
      out[i * 4] = Math.round(u * 127);
      out[i * 4 + 1] = Math.round(v * 127);
    }
  return out;
}

function fromOcta(u: number, v: number): [number, number, number] {
  const z = 1 - Math.abs(u) - Math.abs(v);
  let x = u;
  let y = v;
  if (z < 0) {
    x = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1);
    y = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1);
  }
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** Unpacks a figure file. A server that sent it with its own compression undone hands it over plain. */
export async function unpackFigure(file: ArrayBuffer): Promise<Figure> {
  const head = new Uint8Array(file, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return readFigure(file);
  const plain = new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'));
  return readFigure(await new Response(plain).arrayBuffer());
}

/** Figures kept unpacked at once: a full ring and someone looking through the roster. */
const KEPT = 28;
const cache = new Map<string, { promise: Promise<Figure>; figure?: Figure }>();
const keyFor = (id: CharacterId, part: Part) => `${id}-${part}`;

/** A character playing a part, fetched the first time and kept for a while. */
export function loadFigure(id: CharacterId, part: Part): Promise<Figure> {
  const key = keyFor(id, part);
  let entry = cache.get(key);
  if (entry) {
    // The ones asked for last stay longest.
    cache.delete(key);
    cache.set(key, entry);
    return entry.promise;
  }
  const promise = fetch(`${import.meta.env.BASE_URL}players/${key}.figure`).then(async (r) => {
    if (!r.ok) throw new Error(`${key}: ${r.status}`);
    return unpackFigure(await r.arrayBuffer());
  });
  entry = { promise };
  const made = entry;
  cache.set(key, made);
  promise.then(
    (f) => (made.figure = f),
    () => cache.delete(key),
  );
  for (const old of cache.keys()) {
    if (cache.size <= KEPT) break;
    cache.delete(old);
  }
  return promise;
}

/** The same, if it is already here. */
export const figureHere = (id: CharacterId, part: Part): Figure | undefined => cache.get(keyFor(id, part))?.figure;
