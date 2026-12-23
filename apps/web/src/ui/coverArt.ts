/**
 * The cover of a song without art: a few flat shapes in four colours, like cut paper. Which shapes,
 * which colours and where they lie all come from the title, so a song always has the same cover.
 */

/** The ground, a dark, an accent and a pale colour. */
type Palette = readonly [ground: string, dark: string, pop: string, pale: string];

/** Each with the hue of its ground, which tints the song's card. */
export const PALETTES: readonly { hue: number; colors: Palette }[] = [
  { hue: 7, colors: ['#ff5a43', '#2b0b1c', '#ffd166', '#ffe9dc'] },
  { hue: 255, colors: ['#6b3df5', '#150a3d', '#ff8bd1', '#ece5ff'] },
  { hue: 162, colors: ['#12b886', '#06302b', '#f8f16a', '#dcfaef'] },
  { hue: 223, colors: ['#2f6bff', '#0a1640', '#ff7a59', '#e0eaff'] },
  { hue: 41, colors: ['#ffb81c', '#3a1500', '#e0357a', '#fff1cc'] },
  { hue: 335, colors: ['#e8347d', '#33062a', '#7be0ff', '#ffe0ec'] },
  { hue: 193, colors: ['#20b8e0', '#062b45', '#fff07a', '#dcf6ff'] },
  { hue: 265, colors: ['#8a4dff', '#1d0b3f', '#5df2b5', '#efe6ff'] },
];

/** One piece of paper on a 200 by 200 cover: its outline, and its colour in the palette. */
export interface Shape {
  d: string;
  color: 0 | 1 | 2 | 3;
  /** Drawn as a band this wide along the outline, not filled. */
  band?: number;
}

export interface CoverArt {
  hue: number;
  colors: Palette;
  shapes: Shape[];
  /** Mirrored left to right. */
  flip: boolean;
}

/** Numbers from 0 to 1 that follow from `seed`, always the same ones. */
function random(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

const n = (x: number) => Math.round(x * 10) / 10;
/** Two half circles. The radius is rounded first: halves that do not span it exactly come out oval. */
const circle = (x: number, y: number, radius: number) => {
  const r = Math.round(radius);
  return `M${n(x - r)} ${n(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
};
const poly = (...p: [number, number][]) => `M${p.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`;
const box = (x: number, y: number, w: number, h: number) => poly([x, y], [x + w, y], [x + w, y + h], [x, y + h]);

/** `a` and `b` are the dark and the accent, in either order; `at` picks a number between two. */
type Motif = (a: 1 | 2, b: 1 | 2, at: (from: number, to: number) => number) => Shape[];

export const MOTIFS: readonly Motif[] = [
  // The sun over two hills
  (_a, _b, at) => {
    const y = at(-14, 14);
    return [
      { d: circle(at(60, 140), 80 + y / 2, at(42, 56)), color: 2 },
      { d: `M0 200V${n(138 + y)}Q50 ${n(96 + y)} 100 ${n(130 + y)}T200 ${n(112 + y)}V200Z`, color: 1 },
      { d: `M0 200V${n(172 + y / 2)}Q60 ${n(136 + y / 2)} 120 ${n(164 + y / 2)}T200 ${n(150 + y / 2)}V200Z`, color: 3 },
    ];
  },
  // Arches, one in another
  (a, b, at) => {
    const x = at(70, 130);
    return ([a, b, 0, 3, a] as const).map((color, i) => ({ d: circle(x, 200, 184 - i * 36), color }));
  },
  // Two discs, pale where they meet
  (a, b, at) => {
    const r = at(56, 64);
    const half = at(20, 30);
    const h = Math.sqrt(r * r - half * half);
    return [
      { d: circle(100 - half, 96, r), color: a },
      { d: circle(100 + half, 96, r), color: b },
      { d: `M100 ${n(96 - h)}A${n(r)} ${n(r)} 0 0 1 100 ${n(96 + h)}A${n(r)} ${n(r)} 0 0 1 100 ${n(96 - h)}Z`, color: 3 },
    ];
  },
  // Stairs under a moon
  (a, b, at) => {
    const step = at(30, 37);
    return [
      ...[0, 1, 2, 3, 4].map((i): Shape => ({ d: box(i * 40, 164 - i * step, 40, 200), color: i % 2 ? b : a })),
      { d: circle(at(42, 56), at(48, 62), at(24, 32)), color: 3 },
    ];
  },
  // A mountain lit from one side
  (a, b, at) => {
    const x = at(80, 120);
    const y = at(18, 36);
    return [
      { d: poly([x, y], [190, 200], [10, 200]), color: a },
      { d: poly([x, y], [x, 200], [10, 200]), color: b },
      { d: poly([x, y + 88], [x + 45, 200], [x - 45, 200]), color: 3 },
    ];
  },
  // Waves
  (a, b, at) => {
    const swing = at(28, 46);
    const shift = at(-40, 0);
    return ([3, a, b, a] as const).map((color, i) => ({
      d: `M${n(shift - 10)} ${34 + i * 46}q27.5 ${n(-swing)} 55 0${'t55 0'.repeat(4)}`,
      color,
      band: 22,
    }));
  },
  // Rays out of a corner sun
  (a, b, at) => {
    const y = at(150, 200);
    const ray = (from: number, to: number) => {
      const end = (deg: number): [number, number] => [400 * Math.cos((deg * Math.PI) / 180), y - 400 * Math.sin((deg * Math.PI) / 180)];
      return poly([0, y], end(from), end(to));
    };
    return [
      ...[-14, 16, 46, 76].map((deg, i): Shape => ({ d: ray(deg, deg + 15), color: i % 2 ? 3 : a })),
      { d: circle(0, y, at(58, 78)), color: b },
    ];
  },
  // Four tiles, a quarter disc in each
  (a, b, at) => {
    const turn = Math.floor(at(0, 4));
    const quarter = (x: number, y: number, corner: number) => {
      const [cx, cy, ex, ey, sweep] = [
        [x, y, x + 100, y, 1],
        [x + 100, y, x + 100, y + 100, 1],
        [x + 100, y + 100, x, y + 100, 1],
        [x, y + 100, x, y, 1],
      ][corner % 4];
      const [fx, fy] = [cx + (cy - ey), cy + (ex - cx)];
      return `M${cx} ${cy}L${ex} ${ey}A100 100 0 0 ${sweep} ${fx} ${fy}Z`;
    };
    return [
      { d: box(100, 0, 100, 100), color: 3 },
      { d: box(0, 100, 100, 100), color: b },
      { d: quarter(0, 0, turn), color: a },
      { d: quarter(100, 0, turn + 1), color: b },
      { d: quarter(0, 100, turn + 3), color: 3 },
      { d: quarter(100, 100, turn + 2), color: a },
    ];
  },
  // Slanted strips behind a disc
  (a, b, at) => {
    const lean = at(50, 90);
    const strip = (x: number, w: number) => poly([x + lean, 0], [x + w + lean, 0], [x + w - lean, 200], [x - lean, 200]);
    return [
      { d: strip(28, 26), color: a },
      { d: strip(66, 26), color: 3 },
      { d: strip(104, 26), color: a },
      { d: circle(at(116, 136), at(76, 96), at(40, 50)), color: b },
    ];
  },
  // A flower
  (a, b, at) => {
    const petals = at(0, 1) < 0.5 ? 6 : 8;
    const start = at(0, 1);
    return [
      ...Array.from({ length: petals }, (_, i): Shape => {
        const t = ((i + start) / petals) * 2 * Math.PI;
        return { d: circle(100 + 52 * Math.cos(t), 94 + 52 * Math.sin(t), petals === 6 ? 29 : 23), color: i % 2 ? 3 : b };
      }),
      { d: circle(100, 94, 30), color: a },
    ];
  },
  // An eye
  (a, b, at) => {
    const y = at(88, 104);
    const h = at(130, 160);
    const x = at(84, 116);
    return [
      { d: `M-6 ${n(y)}Q100 ${n(y - h)} 206 ${n(y)}Q100 ${n(y + h)} -6 ${n(y)}Z`, color: 3 },
      { d: circle(x, y, 46), color: b },
      { d: circle(x, y, 22), color: a },
    ];
  },
  // Dots that grow
  (a, b, at) => {
    const small = at(4, 10);
    const grow = at(2, 2.9);
    const down = at(0, 1) < 0.5;
    return Array.from({ length: 16 }, (_, i): Shape => {
      const [x, y] = [i % 4, Math.floor(i / 4)];
      const size = small + (x + (down ? y : 3 - y)) * grow;
      return { d: circle(28 + x * 48, 28 + y * 48, size), color: ([a, b, 3] as const)[(x + 2 * y) % 3] };
    });
  },
  // A bolt across a disc
  (a, b, at) => {
    const x = at(-12, 12);
    return [
      { d: circle(100, 96, at(66, 78)), color: a },
      { d: poly([116 + x, 6], [52 + x, 108], [94 + x, 108], [78 + x, 194], [148 + x, 82], [104 + x, 82]), color: b },
    ];
  },
  // Two lights that cross
  (a, b, at) => {
    const x = at(30, 60);
    const half = at(30, 40);
    return [
      { d: poly([x, 200], [200 - half * 2, 0], [200, 0], [200, half]), color: 3 },
      { d: poly([200 - x, 200], [0, half], [0, 0], [half * 2, 0]), color: b },
      { d: `M0 200V176Q100 ${n(at(120, 146))} 200 176V200Z`, color: a },
    ];
  },
];

export function coverArt(title: string): CoverArt {
  const next = random(title.trim().toLowerCase());
  const { hue, colors } = PALETTES[Math.floor(next() * PALETTES.length)];
  const motif = MOTIFS[Math.floor(next() * MOTIFS.length)];
  const [a, b] = next() < 0.5 ? ([1, 2] as const) : ([2, 1] as const);
  const flip = next() < 0.5;
  return { hue, colors, shapes: motif(a, b, (from, to) => from + next() * (to - from)), flip };
}
