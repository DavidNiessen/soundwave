import type { Figure } from './figure';
import found from './spots.json';
import type { Spot } from './wrap';

/** Where stickers go on a figure, found by tools/stage/players/find_spots.mjs: a server's figure brings its own places. */
export const spotsOf = (f: Figure): readonly (Spot | null | undefined)[] =>
  f.spots ?? (found as unknown as Record<string, (Spot | null)[] | undefined>)[`${f.id}-${f.part}`] ?? [];

/** The way the surface faces at a spot (at rest), sideways and to the front: which way to turn a figure to see it. */
export function facingOf(f: Figure, [tri]: Spot): [x: number, z: number] {
  const [a, b, c] = [0, 1, 2].map((k) => {
    const i = f.index[tri * 3 + k] * 4;
    return [0, 1, 2].map((n) => (f.position[i + n] / 65535) * f.size[n]);
  });
  const [ux, uy, uz] = b.map((v, i) => v - a[i]);
  const [vx, vy, vz] = c.map((v, i) => v - a[i]);
  return [uy * vz - uz * vy, ux * vy - uy * vx];
}
