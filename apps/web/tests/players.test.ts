import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PARTS } from '@soundwave/core/chart/types';
import { CHARACTERS } from '@soundwave/core/net/protocol';
import { checkFigure, unpackFigure } from '../src/render/players/figure';
import { DEFAULT_BAND } from '../src/render/players/roster';

const file = (id: string, part: string) => {
  const b = readFileSync(new URL(`../public/players/${id}-${part}.figure`, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

describe('the players’ figures', () => {
  it.each(CHARACTERS)('has %s ready to play every part', async (id) => {
    for (const part of PARTS) {
      const f = await unpackFigure(file(id, part));
      expect(f).toMatchObject({ id, part });
      // What a server's own are held to is no stricter than what the game's are.
      checkFigure(f);
      expect(f.beats).toBe(part === 'vocals' ? 8 : 4);
      expect(f.frames).toBe(f.beats * 12);
      // Standing on the floor, about as tall as a person.
      expect(Math.abs(f.min[1])).toBeLessThan(0.05);
      expect(f.size[1]).toBeGreaterThan(1.2);
      expect(f.size[1]).toBeLessThan(2.6);
      let top = 0;
      for (const i of f.index) top = Math.max(top, i);
      expect(top).toBeLessThan(f.verts);
      // Every vertex rides joints it has, all of the way, in a colour of the palette.
      for (let i = 0; i < f.verts; i++) {
        const w = f.weights[i * 4] + f.weights[i * 4 + 1] + f.weights[i * 4 + 2];
        if (w !== 255) throw new Error(`${id}-${part}: vertex ${i} weighs ${w}`);
        if (f.joints4[i * 4] >= f.joints || f.joints4[i * 4 + 3] >= f.palette.length) throw new Error(`${id}-${part}: vertex ${i}`);
      }
      // Something to colour for every choice the look page offers; a microphone has no finish.
      const slots = new Set(f.palette.map((c) => c[3]));
      for (const slot of ['top', 'bottom', ...(part === 'vocals' ? [] : ['finish'])]) expect(slots, `${id}-${part}`).toContain(slot);
      // Half floats that are all numbers (an exponent of all ones is infinity or not a number).
      expect(f.anim.some((h) => (h & 0x7c00) === 0x7c00)).toBe(false);
    }
  });

  it('refuses a file that is cut short, or is something else', async () => {
    const whole = file(DEFAULT_BAND.lead, 'lead');
    await expect(unpackFigure(whole.slice(0, whole.byteLength / 2))).rejects.toBeDefined();
    const page = gzipSync('<!doctype html><title>Not here</title>');
    await expect(unpackFigure(new Uint8Array(page).buffer)).rejects.toBeDefined();
  });
});
