import { PARTS, type Part } from '../chart/types.ts';
import type { Figure } from './figure.ts';

export const MATERIAL_MAX = 8 * 1024 * 1024;
export const MAPS = ['base', 'normal', 'surface'] as const;
export const TYPES = ['cloth', 'leather', 'hair', 'eye', 'skin', 'paint', 'metal'] as const;
type Chunk = { offset: number; length: number; hash: string };
type Role = Chunk & { part: Part; figure: string; tris: number; types: number[] };
export interface MaterialHeader {
  v: 1;
  size: 512 | 1024;
  encoding: 'png-rgba8';
  maps: Chunk[];
  roles: Role[];
}
export function requireMaterial(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid character materials.');
}
export async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
}
function fields(value: object, expected: string) {
  requireMaterial(value && Object.keys(value).sort().join(',') === expected);
}
export function materialHeader(bytes: Uint8Array<ArrayBuffer>) {
  requireMaterial(bytes.length >= 4 && bytes.length <= MATERIAL_MAX);
  const n = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  requireMaterial(n <= 16384 && n + 4 <= bytes.length);
  const h = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(4, n + 4))) as MaterialHeader;
  fields(h, 'encoding,maps,roles,size,v');
  requireMaterial(h.v === 1 && h.encoding === 'png-rgba8' && (h.size === 512 || h.size === 1024));
  requireMaterial(Array.isArray(h.maps) && h.maps.length === 3 && Array.isArray(h.roles) && h.roles.length > 0 && h.roles.length <= 4);
  const parts = new Set<Part>();
  const sha = (v: string) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
  for (const m of h.maps) fields(m, 'hash,length,offset');
  for (const r of h.roles) {
    fields(r, 'figure,hash,length,offset,part,tris,types');
    requireMaterial(PARTS.includes(r.part) && !parts.has(r.part) && sha(r.figure));
    parts.add(r.part);
    requireMaterial(Number.isInteger(r.tris) && r.tris > 0 && r.tris <= 60000 && r.length === r.tris * 24);
    requireMaterial(
      Array.isArray(r.types) &&
        r.types.length > 0 &&
        r.types.length <= 48 &&
        r.types.every((t) => Number.isInteger(t) && t >= 0 && t < TYPES.length),
    );
  }
  let at = 0;
  for (const c of [...h.maps, ...h.roles]) {
    requireMaterial(c.offset === at && Number.isInteger(c.length) && c.length > 0 && sha(c.hash));
    at += c.length;
  }
  requireMaterial(n + 4 + at === bytes.length);
  return { header: h, chunk: (c: Chunk) => bytes.subarray(n + 4 + c.offset, n + 4 + c.offset + c.length) };
}

// Deduplicate only identical corners of the same original vertex. A packed tangent
// includes the sign of the bitangent, so mirrored UV islands cannot share a frame.
export function splitCorners(f: Figure, bytes: Uint8Array<ArrayBuffer>) {
  requireMaterial(bytes.length === f.index.length * 8);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const source = new Uint16Array(65535),
    uv = new Uint16Array(65535 * 2),
    tangent = new Int8Array(65535 * 4);
  const index = new Uint16Array(f.index.length);
  const first = new Int32Array(f.verts).fill(-1),
    next = new Int32Array(65535);
  const corners = new Uint32Array(65535);
  let count = 0;
  for (let i = 0; i < index.length; i++) {
    const v = f.index[i],
      p = i * 8;
    let j = first[v],
      steps = 0;
    while (j >= 0) {
      const q = corners[j];
      if (view.getUint32(p) === view.getUint32(q) && view.getUint32(p + 4) === view.getUint32(q + 4)) break;
      requireMaterial(++steps < 256);
      j = next[j];
    }
    if (j < 0) {
      requireMaterial(count < 65535);
      j = count++;
      next[j] = first[v];
      first[v] = j;
      corners[j] = p;
      source[j] = v;
      uv[j * 2] = view.getUint16(p, true);
      uv[j * 2 + 1] = view.getUint16(p + 2, true);
      const x = view.getInt8(p + 4),
        y = view.getInt8(p + 5),
        z = view.getInt8(p + 6),
        w = view.getInt8(p + 7);
      requireMaterial(Math.abs(w) === 127 && Math.abs(Math.hypot(x, y, z) - 127) < 2);
      tangent.set([x, y, z, w], j * 4);
    }
    index[i] = j;
  }
  return { source: source.slice(0, count), index, uv: uv.slice(0, count * 2), tangent: tangent.slice(0, count * 4) };
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let b = 0; b < 8; b++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});
export function crc32(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (const b of bytes) c = (c >>> 8) ^ crcTable[(c ^ b) & 255];
  return ~c >>> 0;
}
// Exactly IHDR, one IDAT and IEND. No profiles, animation or metadata.
export function pngData(bytes: Uint8Array<ArrayBuffer>, size: number) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  requireMaterial(bytes.length > 57 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a);
  let p = 8;
  for (const [type, n] of [
    [0x49484452, 13],
    [0x49444154, bytes.length - 57],
    [0x49454e44, 0],
  ]) {
    requireMaterial(
      v.getUint32(p) === n && v.getUint32(p + 4) === type && v.getUint32(p + n + 8) === crc32(bytes.subarray(p + 4, p + n + 8)),
    );
    p += n + 12;
  }
  requireMaterial(v.getUint32(16) === size && v.getUint32(20) === size && v.getUint32(24) === 0x08060000 && bytes[28] === 0);
  return bytes.subarray(41, bytes.length - 16);
}

export async function readMaterials(data: ArrayBuffer, f: Figure, hash: string) {
  const { header: h, chunk } = materialHeader(new Uint8Array(data));
  const role = h.roles.find((r) => r.part === f.part);
  requireMaterial(role && h.roles.length === 1 && role.figure === hash && role.tris === f.tris && role.types.length === f.palette.length);
  for (const c of [...h.maps, role]) requireMaterial((await digest(chunk(c))) === c.hash);
  const mesh = splitCorners(f, chunk(role));
  const maps: Uint8Array[] = [];
  for (const m of h.maps) {
    const compressed = pngData(chunk(m), h.size);
    const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    const stride = h.size * 4;
    const pixels = new Uint8Array(stride * h.size);
    let at = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        requireMaterial(at + value.length <= pixels.length + h.size);
        for (let i = 0; i < value.length;) {
          const row = Math.floor(at / (stride + 1)),
            x = at % (stride + 1);
          if (!x) {
            requireMaterial(value[i++] === 0);
            at++;
            continue;
          }
          const n = Math.min(stride + 1 - x, value.length - i);
          pixels.set(value.subarray(i, i + n), at - row - 1);
          i += n;
          at += n;
        }
      }
      requireMaterial(at === pixels.length + h.size);
    } finally {
      await reader.cancel();
    }
    maps.push(pixels);
  }
  return { mesh, maps, size: h.size, types: role.types, key: h.maps.map((m) => m.hash).join('-') };
}
