import { PAD_DRAWINGS, PAD_INPUTS } from './padArt';
import type { GlyphStyle, PadInput } from './pads';

export const STYLE_LABEL: Record<GlyphStyle, string> = {
  xbox: 'Xbox',
  ps4: 'PlayStation 4',
  ps5: 'PlayStation 5',
  switch: 'Nintendo Switch',
};

type Face = 'bottom' | 'right' | 'left' | 'top';
const FACE: Record<string, Face> = { b0: 'bottom', b1: 'right', b2: 'left', b3: 'top' };

const XBOX_FACE: Record<Face, string> = { bottom: 'A', right: 'B', left: 'X', top: 'Y' };
const SWITCH_FACE: Record<Face, string> = { bottom: 'B', right: 'A', left: 'Y', top: 'X' };
const PS_FACE: Record<Face, string> = { bottom: 'Cross', right: 'Circle', left: 'Square', top: 'Triangle' };

const SHOULDER: Record<GlyphStyle, Record<string, string>> = {
  xbox: { b4: 'LB', b5: 'RB', b6: 'LT', b7: 'RT', b10: 'LS', b11: 'RS' },
  ps4: { b4: 'L1', b5: 'R1', b6: 'L2', b7: 'R2', b10: 'L3', b11: 'R3' },
  ps5: { b4: 'L1', b5: 'R1', b6: 'L2', b7: 'R2', b10: 'L3', b11: 'R3' },
  switch: { b4: 'L', b5: 'R', b6: 'ZL', b7: 'ZR', b10: 'LS', b11: 'RS' },
};

const MENU: Record<GlyphStyle, Record<string, string>> = {
  xbox: { b8: 'View', b9: 'Menu', b16: 'Guide', b17: 'Share' },
  ps4: { b8: 'Share', b9: 'Options', b16: 'PS', b17: 'Touchpad' },
  ps5: { b8: 'Create', b9: 'Options', b16: 'PS', b17: 'Touchpad' },
  switch: { b8: '−', b9: '+', b16: 'Home', b17: 'Capture' },
};

const DPAD: Record<string, string> = { b12: 'Up', b13: 'Down', b14: 'Left', b15: 'Right' };

function stick(input: PadInput): { side: 'L' | 'R'; dir: 'up' | 'down' | 'left' | 'right' } | undefined {
  const m = /^a(\d+)([+-])$/.exec(input);
  if (!m) return undefined;
  const axis = +m[1];
  if (axis > 3) return undefined;
  const vertical = axis % 2 === 1;
  const neg = m[2] === '-';
  return { side: axis < 2 ? 'L' : 'R', dir: vertical ? (neg ? 'up' : 'down') : neg ? 'left' : 'right' };
}

/** Spoken name of an input, e.g. "Cross", "LB", "D-pad Up", "Left stick Left". */
export function inputName(input: PadInput, style: GlyphStyle): string {
  const face = FACE[input];
  if (face) return style === 'xbox' ? XBOX_FACE[face] : style === 'switch' ? SWITCH_FACE[face] : PS_FACE[face];
  if (SHOULDER[style][input]) return SHOULDER[style][input];
  if (MENU[style][input])
    return style === 'switch' && (input === 'b8' || input === 'b9') ? (input === 'b8' ? 'Minus' : 'Plus') : MENU[style][input];
  if (DPAD[input]) return `D-pad ${DPAD[input]}`;
  const s = stick(input);
  if (s) return `${s.side === 'L' ? 'Left' : 'Right'} stick ${s.dir[0].toUpperCase()}${s.dir.slice(1)}`;
  const b = /^b(\d+)$/.exec(input);
  if (b) return `Button ${+b[1] + 1}`;
  const a = /^a(\d+)([+-])$/.exec(input);
  return a ? `Axis ${+a[1] + 1} ${a[2]}` : input;
}

// The button and its symbol: white with dark ink, as a keycap is. A bright ground swaps them (styles.css).
const PLATE = 'var(--glyph, #fff)';
const INK = 'var(--glyph-ink, #0b0a0f)';
const LINE = { stroke: INK, strokeWidth: 2.6, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

/**
 * The buttons the drawings leave out: the one with the maker's logo on it, Capture, and the capsules
 * beside a PlayStation touchpad.
 */
function ownArt(input: PadInput, style: GlyphStyle): React.ReactNode {
  if (input === 'b8' || input === 'b9')
    return (
      <>
        <rect x="1" y="6" width="30" height="20" rx="10" fill={PLATE} />
        {input === 'b9' ? (
          // Options: three bars.
          <path d="M11 11.6 H21 M11 16 H21 M11 20.4 H21" {...LINE} strokeWidth={2.2} />
        ) : style === 'ps5' ? (
          // Create: three short strokes fanning out.
          <path d="M16 10.4 V15 M10.2 12.4 L12.6 16 M21.8 12.4 L19.4 16 M11.6 20.6 H20.4" {...LINE} strokeWidth={2.2} />
        ) : (
          // Share: one point feeding two.
          <>
            <path d="M11.6 16 L20.4 12 M11.6 16 L20.4 20" {...LINE} strokeWidth={1.8} />
            <circle cx="11.4" cy="16" r="2.4" fill={INK} />
            <circle cx="20.6" cy="11.8" r="2.4" fill={INK} />
            <circle cx="20.6" cy="20.2" r="2.4" fill={INK} />
          </>
        )}
      </>
    );
  if (input === 'b17')
    return (
      <>
        <rect x="3" y="3" width="26" height="26" rx="6" fill={PLATE} />
        <circle cx="16" cy="16" r="6" {...LINE} />
      </>
    );
  if (input !== 'b16') return null;
  return (
    <>
      <circle cx="16" cy="16" r="14" fill={PLATE} />
      {style === 'ps4' || style === 'ps5' ? (
        <text x="16" y="20.6" textAnchor="middle" fontSize="12.5" fontWeight="700" fill={INK}>
          PS
        </text>
      ) : (
        <path d="M9.8 16.2 L16 10.4 L22.2 16.2 M11.8 15 V21.4 H20.2 V15" {...LINE} />
      )}
    </>
  );
}

/** A controller button, trigger or stick direction drawn in the given controller's style. */
export function PadGlyph({ input, style, className }: { input: PadInput; style: GlyphStyle; className?: string }) {
  const name = inputName(input, style);
  const cls = `glyph ${className ?? ''}`;
  const art = PAD_DRAWINGS[PAD_INPUTS[style][input]];
  if (art) {
    const [, , w, h] = art.box;
    return (
      <svg className={cls} viewBox={art.box.join(' ')} style={{ aspectRatio: `${w} / ${h}` }} role="img" aria-label={name}>
        <title>{name}</title>
        {/* A coloured button keeps its dark symbol on any ground. */}
        {art.back && <path d={art.back} fill={art.paths[0][1] ? '#0b0a0f' : INK} />}
        {art.paths.map(([d, colour]) => (
          <path key={d} d={d} fill={colour === 'lit' ? 'var(--act)' : (colour ?? PLATE)} />
        ))}
      </svg>
    );
  }
  const own = ownArt(input, style);
  if (own) {
    return (
      <svg className={cls} viewBox="0 0 32 32" role="img" aria-label={name}>
        <title>{name}</title>
        {own}
      </svg>
    );
  }
  // A button no known controller has: its name on a plate sized to it.
  const w = Math.max(32, 14 + name.length * 7.4);
  return (
    <svg className={cls} viewBox={`0 0 ${w} 32`} style={{ aspectRatio: `${w} / 32` }} role="img" aria-label={name}>
      <title>{name}</title>
      <rect x="1" y="4" width={w - 2} height="24" rx="6" fill={PLATE} />
      <text x={w / 2} y="20.5" textAnchor="middle" fontSize="12.5" fontWeight="700" fill={INK}>
        {name}
      </text>
    </svg>
  );
}
