import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STICKER_SPOTS } from '@soundwave/core/net/protocol';
import { unpackFigure } from '../src/render/players/figure';
import spots from '../src/render/players/spots.json';
import { layFlat, surfaceOf, type Spot } from '../src/render/players/wrap';

/** A tube standing up, `r` round and 0.4 high, its triangles facing out. */
function tube(r: number, around = 40, up = 8) {
  const at = (i: number, j: number) => (((i % around) + around) % around) + j * around;
  const position = new Uint16Array(around * (up + 1) * 4);
  for (let j = 0; j <= up; j++)
    for (let i = 0; i < around; i++) {
      const a = (i / around) * Math.PI * 2;
      const p = [(Math.sin(a) * r + 0.5) * 65535, (j / up) * 0.4 * 65535, (Math.cos(a) * r + 0.5) * 65535];
      position.set(p.map(Math.round), at(i, j) * 4);
    }
  const index: number[] = [];
  for (let j = 0; j < up; j++)
    for (let i = 0; i < around; i++) index.push(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1));
  return surfaceOf({
    position,
    index: Uint16Array.from(index),
    min: [0, 0, 0],
    size: [1, 1, 1],
    verts: position.length / 4,
    tris: index.length / 3,
  });
}
const frontOf = (s: ReturnType<typeof tube>, y: number): Spot => {
  const tri = 2 * 40 * Math.floor(y / 0.05);
  const [x, h, z] = [0, 1, 2].map((a) => [0, 1, 2].reduce((sum, k) => sum + s.at[s.corner[tri * 3 + k] * 3 + a] / 3, 0));
  return [tri, x, h, z, 0.05];
};

describe('a sticker on a curved surface', () => {
  it('bends round it: what is far round the tube is as far on the sheet, not as seen from the front', () => {
    const r = 0.06;
    const s = tube(r);
    const spot = frontOf(s, 0.2);
    const { sheet, tris } = layFlat(s, spot, 0.1);
    const seen = new Set(tris.flatMap((t) => [...s.corner.subarray(t * 3, t * 3 + 3)]));
    const start = Math.atan2(spot[1] - 0.5, spot[3] - 0.5);
    let far = 0;
    for (const p of seen) {
      const round = (Math.atan2(s.at[p * 3] - 0.5, s.at[p * 3 + 2] - 0.5) - start) * r;
      expect(sheet[p * 2]).toBeCloseTo(round, 2);
      expect(sheet[p * 2 + 1]).toBeCloseTo(s.at[p * 3 + 1] - spot[2], 2);
      far = Math.max(far, Math.abs(round));
    }
    // Past the side of the tube, which a flat picture laid over it could never reach.
    expect(far).toBeGreaterThan(r * 1.5);
  });

  it('never shows a second time where the sheet meets itself at the back', () => {
    const r = 0.03;
    const s = tube(r);
    const { sheet, tris } = layFlat(s, frontOf(s, 0.2), 0.12);
    // No triangle runs across the sheet from one side to the other.
    for (const t of tris) {
      const x = [0, 1, 2].map((k) => sheet[s.corner[t * 3 + k] * 2]);
      expect(Math.max(...x) - Math.min(...x)).toBeLessThan(0.02);
    }
  });
});

it('every figure has all its places for stickers, on its own surface', async () => {
  const folder = new URL('../public/players/', import.meta.url);
  const files = readdirSync(folder).filter((f) => f.endsWith('.figure'));
  expect(Object.keys(spots).sort()).toEqual(files.map((f) => f.slice(0, -7)).sort());
  for (const file of files) {
    const bytes = readFileSync(new URL(file, folder));
    const f = await unpackFigure(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer);
    const list = (spots as unknown as Record<string, Spot[]>)[file.slice(0, -7)];
    expect(list).toHaveLength(STICKER_SPOTS);
    for (const [tri, x, y, z] of list) {
      // The point lies within its triangle's box: a figure built anew needs its places found anew.
      const corners = [0, 1, 2].map((k) => [0, 1, 2].map((a) => f.min[a] + (f.position[f.index[tri * 3 + k] * 4 + a] / 65535) * f.size[a]));
      [x, y, z].forEach((v, a) => {
        expect(v).toBeGreaterThan(Math.min(...corners.map((c) => c[a])) - 1e-3);
        expect(v).toBeLessThan(Math.max(...corners.map((c) => c[a])) + 1e-3);
      });
    }
  }
}, 30_000);
