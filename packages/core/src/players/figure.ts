/**
 * The figure file: one character playing one part, as tools/stage/players writes it and the stage
 * draws it. The game reads its own with this, and both the game and a server look closely at the
 * ones a server hands out (`checkFigure`), which anyone may have made: a figure is numbers and
 * colours only, never anything that runs.
 */
import { PARTS, type Part } from '../chart/types.ts';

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

/** Where a sticker goes: a triangle, the point on it (metres), and half the sticker's size there. */
export type Spot = [tri: number, x: number, y: number, z: number, half: number];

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
  /** Its places for stickers, in the order the game names them. The game's own figures have theirs in spots.json. */
  spots?: (Spot | null)[];
}

/** One character playing one part, as tools/stage/players writes it. */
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
  if (head?.v !== 1) throw new Error(`figure version ${String(head?.v)}`);
  const { verts: n, tris, joints, frames } = head;
  // Before anything is set aside for them: how much there is of each is what the file itself says.
  for (const count of [n, tris, joints, frames])
    if (!Number.isInteger(count) || count < 1 || count > 65535) throw new Error('not a figure');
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
  const { v, id, part, beats, min, size, palette, finish, spots } = head;
  const known: Head = { v, id, part, verts: n, tris, joints, frames, beats, min, size, palette, finish };
  if (spots) known.spots = spots;
  return { ...known, position, normal, outward: outwards(position, normal, n), joints4, weights, index, anim };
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

/** The most a figure file may take, packed and unpacked (the game's own are a quarter of that at most). */
export const FIGURE_MAX = 1024 * 1024;
const PLAIN_MAX = 4 * 1024 * 1024;

/** Unpacks a figure file. A server that sent it with its own compression undone hands it over plain. */
export async function unpackFigure(file: ArrayBuffer): Promise<Figure> {
  const head = new Uint8Array(file, 0, Math.min(2, file.byteLength));
  if (head[0] !== 0x1f || head[1] !== 0x8b) return readFigure(file);
  // Read piece by piece: a small file can unpack to far more than there is room for.
  const reader = new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const pieces: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > PLAIN_MAX) {
      void reader.cancel().catch(() => {});
      throw new Error('it unpacks to more than a figure takes');
    }
    pieces.push(value);
  }
  const plain = new Uint8Array(size);
  let at = 0;
  for (const p of pieces) {
    plain.set(p, at);
    at += p.length;
  }
  return readFigure(plain.buffer);
}

/** What a figure from a server may have at most: roomy beside the game's own, and still quick to draw sixteen of. */
export const FIGURE_LIMITS = { verts: 40_000, tris: 60_000, joints: 32, frames: 192, palette: 48 } as const;
const SLOTS: readonly unknown[] = [undefined, 'top', 'bottom', 'finish'];
const COLOUR = /^#[0-9a-f]{6}$/i;
const within = (v: unknown, low: number, high: number): v is number => typeof v === 'number' && v >= low && v <= high;

/**
 * Looks closely at a figure someone else made: everything in it is of its kind, within the limits,
 * and points only at what is there. Throws a sentence that says what is wrong with it.
 */
export function checkFigure(f: Figure): void {
  const wrong = (why: string): never => {
    throw new Error(why);
  };
  if (!PARTS.includes(f.part)) wrong('It does not say which part it plays.');
  const { verts, tris, joints, frames, palette } = f;
  if (verts > FIGURE_LIMITS.verts) wrong(`It has ${verts} vertices, and can have ${FIGURE_LIMITS.verts}.`);
  if (tris > FIGURE_LIMITS.tris) wrong(`It has ${tris} triangles, and can have ${FIGURE_LIMITS.tris}.`);
  if (joints > FIGURE_LIMITS.joints) wrong(`It has ${joints} joints, and can have ${FIGURE_LIMITS.joints}.`);
  if (frames > FIGURE_LIMITS.frames) wrong(`Its loop has ${frames} frames, and can have ${FIGURE_LIMITS.frames}.`);
  if (!Number.isInteger(f.beats) || !within(f.beats, 1, 16)) wrong('Its loop has to be 1 to 16 whole beats long.');
  const box = (v: unknown, low: number, high: number) => Array.isArray(v) && v.length === 3 && v.every((x) => within(x, low, high));
  if (!box(f.min, -4, 4) || !box(f.size, 1e-6, 6)) wrong('Its size is not one a player on the stage can have.');
  if (!Array.isArray(palette) || !palette.length || palette.length > FIGURE_LIMITS.palette)
    wrong(`It needs 1 to ${FIGURE_LIMITS.palette} colours.`);
  for (const c of palette)
    if (
      !Array.isArray(c) ||
      !COLOUR.test(String(c[0])) ||
      ![CLOTH, SKIN, FLAT, INSTRUMENT].includes(c[1]) ||
      !within(c[2], 0, 500) ||
      !SLOTS.includes(c[3])
    )
      wrong('One of its colours is not one.');
  if (!COLOUR.test(String(f.finish))) wrong('The colour of its instrument is not one.');
  if (f.index.some((i) => i >= verts)) wrong('One of its triangles has a corner that is not there.');
  for (let i = 0; i < verts * 4; i += 4) {
    if (f.joints4[i] >= joints || f.joints4[i + 1] >= joints || f.joints4[i + 2] >= joints)
      wrong('A vertex hangs on a joint that is not there.');
    if (f.joints4[i + 3] >= palette.length) wrong('A vertex has a colour that is not there.');
    if (!(f.weights[i] + f.weights[i + 1] + f.weights[i + 2])) wrong('A vertex hangs on no joint.');
  }
  // Half floats: 0x4900 is 10. Nothing on a stage moves further than that, and infinity is above it too.
  if (f.anim.some((h) => (h & 0x7fff) > 0x4900)) wrong('Its loop moves something out of sight.');
  if (f.spots === undefined) return;
  const spot = (s: unknown) =>
    s === null ||
    (Array.isArray(s) &&
      s.length === 5 &&
      Number.isInteger(s[0]) &&
      within(s[0], 0, tris - 1) &&
      s.slice(1, 4).every((x) => within(x, -6, 6)) &&
      within(s[4], 0.01, 0.2));
  if (!Array.isArray(f.spots) || f.spots.length > 8 || !f.spots.every(spot)) wrong('One of its places for stickers is not on it.');
}
