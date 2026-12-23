import { describe, expect, it } from 'vitest';
import { coverArt, MOTIFS, PALETTES } from '../src/ui/coverArt';

describe('covers for songs without art', () => {
  const titles = Array.from({ length: 1000 }, (_, i) => `Song number ${i}`);

  it('are the same every time for a title, whatever its case and the spaces around it', () => {
    expect(coverArt('Paper Suns')).toEqual(coverArt('  paper suns '));
    expect(coverArt('Paper Suns')).not.toEqual(coverArt('Paper Sun'));
  });

  it('draw something for every title, an empty one and one in another script too', () => {
    for (const t of ['', '夜に駆ける', '🎵', ...titles]) {
      const { shapes } = coverArt(t);
      expect(shapes.length).toBeGreaterThan(1);
      for (const s of shapes) expect(s.d).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it('use every colour set, and rarely look alike', () => {
    const arts = titles.map(coverArt);
    expect(new Set(arts.map((a) => a.hue)).size).toBe(PALETTES.length);
    expect(new Set(arts.map((a) => `${a.hue} ${a.shapes.length} ${a.shapes[0].color}`)).size).toBeGreaterThan(MOTIFS.length);
    expect(new Set(arts.map((a) => JSON.stringify(a))).size).toBeGreaterThan(950);
  });
});
