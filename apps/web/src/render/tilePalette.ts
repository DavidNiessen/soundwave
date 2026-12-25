/**
 * The colours of a tile, as they show on screen (sRGB: the highway's shaders write them as they
 * are, and the track editor draws with them), in the order of TILE_BANDS: from the top of the bar
 * down, its dark top edge, the line of light just inside it, its upper band, a darker dip, its
 * middle, its deep lower band, the light rising from its base and the pale base plate; then the
 * white of the light it reflects, the streak down its left end, the light and the shade of its
 * sustain rod, and the glow round it.
 */
export const TILE_BANDS = ['edge', 'hi', 'up', 'dip', 'mid', 'low', 'rise', 'base', 'glare', 'streak', 'rodHi', 'rodLo', 'halo'] as const;
/** One palette per lane, then the tiles that hold overdrive (silver) and every tile while overdrive lasts (light blue). */
export const TILE_PALETTES = [
  // green
  [0x107100, 0xa5f6c4, 0x12a200, 0x0f7000, 0x0a7500, 0x005002, 0x086a00, 0xb8f1ba, 0xc1e5c2, 0x94f5c4, 0x4ba750, 0x176c1a, 0x03ab00],
  // red
  [0x9a0800, 0xffb08c, 0xd81c06, 0x990900, 0x9e1002, 0x6c0a00, 0x900b00, 0xfbaf9d, 0xffccbf, 0xffac7e, 0xc8553e, 0x8a2414, 0xe02810],
  // yellow
  [0x9a7008, 0xffef65, 0xe5b115, 0xa05e00, 0xb06a00, 0x703000, 0x8a5300, 0xffecb8, 0xfffbc9, 0xfff9a3, 0xc4a157, 0x8a6a1c, 0xe8a812],
  // blue
  [0x00548c, 0xa8c6ff, 0x0079c9, 0x00538c, 0x005792, 0x003a65, 0x004e85, 0x99c9ff, 0xbfddff, 0xa8c1ff, 0x2581d4, 0x00508a, 0x007fd4],
  // orange
  [0xa14b19, 0xffd195, 0xe97a26, 0xa23d1c, 0xad461e, 0x711c13, 0x923519, 0xffceb3, 0xffe4cd, 0xffd5a6, 0xcd7d53, 0x904b21, 0xed742c],
  // holds overdrive
  [0x94a1be, 0xf4fcff, 0xc2cde5, 0x8392b1, 0xa0afd0, 0x6c7b9f, 0x94a0b1, 0xe9f4ff, 0xf5ffff, 0xecf7ff, 0xb2b6c8, 0x74798a, 0xdceaff],
  // overdrive
  [0x56acdb, 0xecfffe, 0x95d7fd, 0x359dcf, 0x56bbf1, 0x0085bc, 0x70a8c0, 0xdff8ff, 0xf7fffb, 0xe1fbff, 0x96bcdd, 0x577f9d, 0xcdefff],
];
export const PHRASE_KIND = 5;
export const DRIVE_KIND = 6;
export type TileBand = (typeof TILE_BANDS)[number];

/**
 * The sets of lane colours a player can choose from (Settings, Playing). In the standard colours a
 * player who mixes up red and green sees some lanes as nearly one colour, and in part the same goes
 * for blue and yellow. The other two sets were searched for with a simulation of those kinds of
 * sight, so that every two lanes stay apart in it, from the violet deck and from the tiles of
 * overdrive (tests/lanes.test.ts measures them).
 */
export const LANE_COLOURS = {
  standard: [0x3ddc5a, 0xff3b4e, 0xffd23d, 0x3a8bff, 0xff8a1f],
  redGreen: [0x53a0ff, 0xeba002, 0xbf6d9d, 0x82f59e, 0x967600],
  blueYellow: [0xd63053, 0x408dea, 0xbad074, 0xf57bec, 0x857d0b],
} as const;
export type LaneColours = keyof typeof LANE_COLOURS;
export const isLaneColours = (v: unknown): v is LaneColours => typeof v === 'string' && Object.hasOwn(LANE_COLOURS, v);

/** How the lanes are told apart: their colours, and a shape of its own on each lane's tiles and target. */
export interface LaneLook {
  colours: LaneColours;
  shapes: boolean;
}
export const PLAIN_LANES: LaneLook = { colours: 'standard', shapes: false };

/** A lane's colour as the page writes it. */
export const laneHex = (set: LaneColours) => LANE_COLOURS[set].map((c) => `#${c.toString(16).padStart(6, '0')}`);

/** `c` turned `k` of the way to `to`, both as 0xrrggbb. */
const mixed = (c: number, to: number, k: number) =>
  [16, 8, 0].reduce((sum, s) => sum + (Math.round(((c >> s) & 255) * (1 - k) + ((to >> s) & 255) * k) << s), 0);

/** The bands of a tile in any colour, as far from it as the standard tiles' bands are from theirs. */
const BAND_MIX: Record<TileBand, readonly [to: number, k: number]> = {
  edge: [0x000000, 0.45],
  hi: [0xffffff, 0.6],
  up: [0x000000, 0.08],
  dip: [0x000000, 0.42],
  mid: [0x000000, 0.36],
  low: [0x000000, 0.58],
  rise: [0x000000, 0.46],
  base: [0xffffff, 0.68],
  glare: [0xffffff, 0.76],
  streak: [0xffffff, 0.62],
  rodHi: [0x000000, 0.2],
  rodLo: [0x000000, 0.5],
  halo: [0x000000, 0.05],
};
const made = new Map<LaneColours, readonly (readonly number[])[]>([['standard', TILE_PALETTES]]);

/** Every kind of tile in a set of lane colours, laid out as TILE_PALETTES. */
export function tilePalettes(set: LaneColours): readonly (readonly number[])[] {
  let p = made.get(set);
  if (!p) {
    p = [...LANE_COLOURS[set].map((c) => TILE_BANDS.map((b) => mixed(c, ...BAND_MIX[b]))), ...TILE_PALETTES.slice(PHRASE_KIND)];
    made.set(set, p);
  }
  return p;
}

/** One colour of a kind of tile, as a number (0xrrggbb). */
export const tileColour = (kind: number, name: TileBand, set: LaneColours = 'standard') =>
  tilePalettes(set)[kind][TILE_BANDS.indexOf(name)];
