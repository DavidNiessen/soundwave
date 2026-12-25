import type { Part } from '@soundwave/core/chart/types';
import type { CharacterId } from '@soundwave/core/net/protocol';
import type { Figure } from './figure';
import found from './spots.json';
import type { Spot } from './wrap';

/** Where stickers go on a character at a part, found by tools/stage/players/find_spots.mjs. */
export const spotsOf = (id: CharacterId, part: Part): readonly (Spot | null | undefined)[] =>
  (found as unknown as Record<string, (Spot | null)[] | undefined>)[`${id}-${part}`] ?? [];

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
