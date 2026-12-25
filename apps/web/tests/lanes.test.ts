import { describe, expect, it } from 'vitest';
import { laneLight } from '../src/input/lightbar';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/game/settings';
import { DRIVE_KIND, LANE_COLOURS, PHRASE_KIND, TILE_BANDS, tileColour, TILE_PALETTES, tilePalettes } from '../src/render/tilePalette';

/** Red, green and blue as someone sees them who lacks one kind of cone (Machado, Oliveira and Fernandes 2009, in linear light). */
const SIGHT = {
  usual: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
type Sight = keyof typeof SIGHT;

/** A colour's place in Oklab as `sight` sees it: equal distances there look about equally different. */
function seen(colour: number, sight: Sight): number[] {
  const rgb = [16, 8, 0].map((s) => {
    const v = ((colour >> s) & 255) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const m = SIGHT[sight];
  const [r, g, b] = [0, 3, 6].map((i) => Math.min(1, Math.max(0, m[i] * rgb[0] + m[i + 1] * rgb[1] + m[i + 2] * rgb[2])));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const a = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * a - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * a + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * a - 0.808675766 * s,
  ];
}
const apart = (x: number, y: number, sight: Sight) => Math.hypot(...seen(x, sight).map((v, i) => v - seen(y, sight)[i]));
/** How far apart the two lanes are that look the most alike. */
const closest = (set: readonly number[], sight: Sight) =>
  Math.min(...set.flatMap((x, i) => set.slice(i + 1).map((y) => apart(x, y, sight))));

describe('lane colours', () => {
  it('keep every two lanes apart for the sight they are made for, far better than the standard ones', () => {
    for (const [set, sights] of [
      ['redGreen', ['protan', 'deutan']],
      ['blueYellow', ['tritan']],
    ] as const) {
      expect(closest(LANE_COLOURS[set], 'usual')).toBeGreaterThan(0.15);
      for (const sight of sights) {
        expect(closest(LANE_COLOURS[set], sight)).toBeGreaterThan(0.13);
        expect(closest(LANE_COLOURS[set], sight)).toBeGreaterThan(1.35 * closest(LANE_COLOURS.standard, sight));
      }
    }
  });

  it('stay clear of the tiles of overdrive', () => {
    for (const [set, sight] of [
      ['redGreen', 'protan'],
      ['redGreen', 'deutan'],
      ['blueYellow', 'tritan'],
    ] as const)
      for (const c of LANE_COLOURS[set]) for (const od of [0xe4ecfb, 0x7fd2ff]) expect(apart(c, od, sight)).toBeGreaterThan(0.09);
  });

  it('leave the standard tiles as they are, and overdrive’s tiles the same in every set', () => {
    expect(tilePalettes('standard')).toBe(TILE_PALETTES);
    for (const set of ['redGreen', 'blueYellow'] as const) {
      expect(tilePalettes(set)).toHaveLength(TILE_PALETTES.length);
      for (const kind of [PHRASE_KIND, DRIVE_KIND]) for (const b of TILE_BANDS) expect(tileColour(kind, b, set)).toBe(tileColour(kind, b));
      expect(tileColour(0, 'up', set)).not.toBe(tileColour(0, 'up'));
    }
  });

  it('light a controller in a colour of the set', () => {
    expect(laneLight(3, 'standard')).toEqual({ r: 0, g: 70, b: 255 });
    const { r, b } = laneLight(0, 'redGreen');
    expect(b).toBe(255);
    expect(b).toBeGreaterThan(r + 100);
  });

  it('are standard and without shapes until chosen, whatever is stored', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ laneColours: 'standard', laneShapes: false });
    expect(normalizeSettings({ laneColours: 'toString' as never, laneShapes: 1 as never })).toMatchObject({
      laneColours: 'standard',
      laneShapes: false,
    });
    expect(normalizeSettings({ laneColours: 'redGreen', laneShapes: true })).toMatchObject({ laneColours: 'redGreen', laneShapes: true });
  });
});
