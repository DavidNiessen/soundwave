/**
 * Writes apps/web/src/input/padArt.ts from Kenney's "Input Prompts" pack (kenney.nl, CC0 1.0): the drawings
 * of the controller buttons the game shows. The pack is not in the repository.
 *
 *   node tools/input/build_pad_art.mjs <folder of the unpacked pack>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const pack = process.argv[2];
if (!pack) throw new Error('Give the folder of the unpacked pack.');

const DIRS = ['up', 'down', 'left', 'right'];
const DPAD = { up: 'b12', down: 'b13', left: 'b14', right: 'b15' };
const AXIS = { up: '1-', down: '1+', left: '0-', right: '0+' };
const AXIS_R = { up: '3-', down: '3+', left: '2-', right: '2+' };
const shared = (p) =>
  Object.fromEntries(
    DIRS.flatMap((d) => [
      [DPAD[d], `${p}_dpad_${d}`],
      [`a${AXIS[d]}`, `${p}_stick_l_${d}`],
      [`a${AXIS_R[d]}`, `${p}_stick_r_${d}`],
    ]),
  );
const ps = (face, touchpad) => ({
  b0: `playstation_button_${face}cross`,
  b1: `playstation_button_${face}circle`,
  b2: `playstation_button_${face}square`,
  b3: `playstation_button_${face}triangle`,
  b4: 'playstation_trigger_l1',
  b5: 'playstation_trigger_r1',
  b6: 'playstation_trigger_l2',
  b7: 'playstation_trigger_r2',
  b10: 'playstation_button_l3',
  b11: 'playstation_button_r3',
  b17: touchpad,
  ...shared('playstation'),
});
// Which drawing stands for which input. What is missing here (the makers' logo buttons, Capture,
// and PlayStation's Options and Share, whose lettering is too small for a hint) is drawn by glyphs.tsx.
const SETS = {
  xbox: [
    'Xbox Series',
    {
      b0: 'xbox_button_color_a',
      b1: 'xbox_button_color_b',
      b2: 'xbox_button_color_x',
      b3: 'xbox_button_color_y',
      b4: 'xbox_lb',
      b5: 'xbox_rb',
      b6: 'xbox_lt',
      b7: 'xbox_rt',
      b8: 'xbox_button_view',
      b9: 'xbox_button_menu',
      b10: 'xbox_ls',
      b11: 'xbox_rs',
      b17: 'xbox_button_share',
      ...shared('xbox'),
    },
  ],
  ps4: ['PlayStation Series', ps('color_', 'playstation4_touchpad_press')],
  ps5: ['PlayStation Series', ps('', 'playstation5_touchpad_press')],
  switch: [
    'Nintendo Switch',
    {
      b0: 'switch_button_b',
      b1: 'switch_button_a',
      b2: 'switch_button_y',
      b3: 'switch_button_x',
      b4: 'switch_button_l',
      b5: 'switch_button_r',
      b6: 'switch_button_zl',
      b7: 'switch_button_zr',
      b8: 'switch_button_minus',
      b9: 'switch_button_plus',
      b10: 'switch_stick_l_press',
      b11: 'switch_stick_r_press',
      b16: 'switch_button_home',
      ...shared('switch'),
    },
  ],
};

/** The box around a path. Its commands are all absolute (M, L, Q), so every pair of numbers is a point. */
function box(d) {
  const n = d.match(/-?[\d.]+/g).map(Number);
  const xs = n.filter((_, i) => i % 2 === 0);
  const ys = n.filter((_, i) => i % 2 === 1);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const join4 = (bs) => [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(...bs.map((b) => b[i])));
const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);

function read(folder, name) {
  const svg = readFileSync(join(pack, folder, 'Vector', `${name}.svg`), 'utf8');
  const paths = [...svg.matchAll(/<path[^>]*fill="(#\w+)"[^>]* d="([^"]+)"/g)].map((m) => ({ fill: m[1].toUpperCase(), d: m[2] }));
  if (!paths.length || /[a-z]/.test(paths.map((p) => p.d).join(''))) throw new Error(`${name} is not drawn as expected`);
  const all = join4(paths.map((p) => box(p.d)));
  // The symbol is a hole in the button. The button's own outline goes under it in ink, so the symbol
  // has the same contrast on any ground.
  const parts = paths.flatMap((p) => p.d.split(/(?=M)/)).map((d) => d.trim());
  const outline = parts.reduce((a, b) => (area(box(b)) > area(box(a)) ? b : a));
  const back = parts.length > paths.length && area(box(outline)) > area(all) * 0.8 ? outline : undefined;
  const [x, y, r, b] = all;
  const pad = 1;
  return {
    box: [x - pad, y - pad, r - x + pad * 2, b - y + pad * 2].map((v) => +v.toFixed(2)),
    ...(back ? { back } : {}),
    // White is the button, the pack's red is what is pressed; a face button keeps its own colour.
    paths: paths.map(({ fill, d }) => (fill === '#FFFFFF' ? [d] : [d, fill === '#E73246' ? 'lit' : fill])),
  };
}

const drawings = {};
const inputs = {};
for (const [style, [folder, set]] of Object.entries(SETS)) {
  inputs[style] = set;
  for (const name of Object.values(set)) drawings[name] ??= read(folder, name);
}
writeFileSync(
  new URL('../../apps/web/src/input/padArt.ts', import.meta.url),
  `/**
 * Drawings of controller buttons from Kenney's "Input Prompts" (kenney.nl, CC0 1.0), written by
 * tools/input/build_pad_art.mjs. Change that, not this.
 */
import type { GlyphStyle, PadInput } from './pads';

export interface PadDrawing {
  /** The drawing's own bounds: x, y, width, height. */
  box: number[];
  /** The button's outline, filled with ink under the holes that make its symbol. */
  back?: string;
  /** Each path, and its colour where it is not the button's own ('lit': the direction pressed). */
  paths: string[][];
}

export const PAD_INPUTS: Record<GlyphStyle, Record<PadInput, string>> = ${JSON.stringify(inputs, null, 2)};

export const PAD_DRAWINGS: Record<string, PadDrawing> = ${JSON.stringify(drawings, null, 2)};
`,
);
