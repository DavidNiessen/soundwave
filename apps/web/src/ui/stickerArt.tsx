/**
 * How the stickers look: each one's outline, its ground and its drawing, on a 200 by 200 sheet.
 * What earns them is in packages/core/src/game/stickers.ts; the finish is laid on in Sticker.tsx.
 */
import type { ReactNode, SVGProps } from 'react';
import type { FamilyId } from '@soundwave/core/game/progress';
import type { SecretId } from '@soundwave/core/game/stickers';
import ace from './players/ace.webp';
import kit from './players/kit.webp';
import nova from './players/nova.webp';
import rook from './players/rook.webp';

export interface Art {
  /** The outline it is cut along. */
  d: string;
  /** The colour it is printed on (a metal finish and the glowing ink have their own). */
  ground?: string;
  draw(label: string): ReactNode;
}

const INK = '#0b0a0f';
const line = { stroke: INK, strokeWidth: 5, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;
/** White around letters that stand on a drawing, or ink around white ones. */
const halo = (stroke: string, strokeWidth: number) => ({ stroke, strokeWidth, strokeLinejoin: 'round', paintOrder: 'stroke' }) as const;

/** A word on a sticker: where its middle and its foot are, and how large. */
export function Word({
  x,
  y,
  size,
  children,
  ...rest
}: { x: number; y: number; size: number; children: string } & SVGProps<SVGTextElement>) {
  return (
    <text x={x} y={y} fontSize={size} fontWeight={700} letterSpacing="-0.03em" textAnchor="middle" fill={INK} {...rest}>
      {children}
    </text>
  );
}
const Disc = ({ x, y, r, fill }: { x: number; y: number; r: number; fill: string }) => <circle cx={x} cy={y} r={r} fill={fill} {...line} />;
/** Longer numbers are set smaller. */
const fit = (t: string) => (t.length > 3 ? 0.72 : t.length > 2 ? 0.84 : 1);

const ROUND = 'M100 12A88 88 0 1 1 99.9 12Z';
const STAR = 'M100 8L127 66 190 74 144 118 156 182 100 151 44 182 56 118 10 74 73 66Z';
/** A song's own sticker is a record sleeve. */
export const SLEEVE = 'M26 12H174Q188 12 188 26V174Q188 188 174 188H26Q12 188 12 174V26Q12 12 26 12Z';

export const MILESTONE_ART: Record<FamilyId, Art> = {
  plays: {
    d: ROUND,
    ground: '#26222f',
    draw: (n) => (
      <>
        {[74, 62, 50].map((r) => (
          <circle key={r} cx={100} cy={100} r={r} fill="none" stroke={INK} strokeOpacity={0.5} strokeWidth={3} />
        ))}
        <Disc x={100} y={100} r={42} fill="#ff8a5c" />
        <Word x={100} y={108} size={42 * fit(n)}>
          {n}
        </Word>
        <Word x={100} y={125} size={13}>
          SONGS
        </Word>
      </>
    ),
  },
  songs: {
    d: 'M22 46L118 18 182 32 188 160 84 188 18 170Z',
    ground: '#8fe3ff',
    draw: (n) => (
      <>
        {(
          [
            [-13, '#ff5a43'],
            [-1, '#ffd23d'],
            [11, '#fff'],
          ] as const
        ).map(([turn, fill], i) => (
          <rect
            key={turn}
            x={42 + i * 8}
            y={42}
            width={98}
            height={98}
            rx={9}
            fill={fill}
            {...line}
            transform={`rotate(${turn} 100 100)`}
          />
        ))}
        <Word x={107} y={108} size={54 * fit(n)} transform="rotate(11 100 100)">
          {n}
        </Word>
        <Word x={100} y={170} size={17}>
          DIFFERENT
        </Word>
      </>
    ),
  },
  days: {
    d: 'M24 34H176V180H24Z',
    ground: '#fff',
    draw: (n) => (
      <>
        <path d="M24 34H176V74H24Z" fill="#ff4d6d" {...line} />
        <path d="M62 20V48M138 20V48" {...line} strokeWidth={10} />
        <Word x={100} y={142} size={72 * fit(n)}>
          {n}
        </Word>
        <Word x={100} y={167} size={18}>
          IN A ROW
        </Word>
      </>
    ),
  },
  hits: {
    d: 'M58 14H142L188 186H12Z',
    ground: '#7a55e8',
    draw: (n) => (
      <>
        <path d="M79 14L56 186M100 14V186M121 14L144 186" stroke={INK} strokeOpacity={0.45} strokeWidth={3} />
        {(
          [
            [31, 150, '#3ddc5a'],
            [73, 40, '#ff3b4e'],
            [104, 70, '#ffd23d'],
            [143, 150, '#3a8bff'],
            [68, 160, '#ff3b4e'],
          ] as const
        ).map(([x, y, fill]) => (
          <rect key={x} x={x - 3} y={y} width={32} height={14} rx={6} fill={fill} {...line} strokeWidth={4} />
        ))}
        <Word x={100} y={124} size={52 * fit(n) + 4} {...halo(INK, 10)} fill="#fff">
          {n}
        </Word>
        <Word x={100} y={143} size={16} {...halo(INK, 7)} fill="#fff">
          NOTES
        </Word>
      </>
    ),
  },
  bestStreak: {
    d: 'M112 6L28 112H84L66 194 172 80H112L142 6Z',
    ground: '#42e6c8',
    draw: (n) => (
      <Word x={100} y={108} size={64 * fit(n)} {...halo('#fff', 12)} transform="rotate(-9 100 95)">
        {n}
      </Word>
    ),
  },
  fiveStars: {
    d: STAR,
    ground: '#a98bff',
    draw: (n) => (
      <>
        <Word x={100} y={124} size={58 * fit(n)}>
          {n}
        </Word>
        <Word x={100} y={140} size={12}>
          FIVE STARS
        </Word>
      </>
    ),
  },
  gold: {
    d: 'M100 8L160 34 188 96 164 160 100 192 36 160 12 96 40 34Z',
    ground: '#ff9d5c',
    draw: (n) => (
      <>
        <path transform="translate(16 8) scale(.84)" d={STAR} fill="#ffd23d" {...line} />
        <Word x={100} y={114} size={50 * fit(n)}>
          {n}
        </Word>
        <Word x={100} y={129} size={14}>
          GOLD
        </Word>
      </>
    ),
  },
  fullCombos: {
    d: 'M100 8L122 26 150 20 160 47 188 56 180 84 198 107 176 126 178 154 150 158 136 184 110 172 84 188 68 164 40 162 40 133 16 118 30 93 16 68 42 55 48 26 76 28Z',
    ground: '#ff6fb5',
    draw: (n) => (
      <>
        <Disc x={103} y={102} r={56} fill="#fff" />
        <Word x={103} y={113} size={58 * fit(n)}>
          {n}
        </Word>
        <Word x={103} y={131} size={13}>
          FULL COMBO
        </Word>
      </>
    ),
  },
  expert: {
    d: 'M100 14C40 14 16 56 22 98 25 122 44 128 48 142V178H152V142C156 128 175 122 178 98 184 56 160 14 100 14Z',
    ground: '#ff4b3e',
    draw: (n) => (
      <>
        <ellipse cx={66} cy={92} rx={25} ry={27} fill={INK} />
        <ellipse cx={134} cy={92} rx={25} ry={27} fill={INK} />
        <path d="M100 112L90 132H110Z" fill={INK} />
        <path d="M76 178V152M100 178V152M124 178V152" {...line} />
        <Word x={66} y={103} size={34 * fit(n)} fill="#fff">
          {n}
        </Word>
        <Word x={100} y={55} size={22}>
          EXPERT
        </Word>
      </>
    ),
  },
  everyPart: {
    d: 'M20 20H180V180H20Z',
    ground: '#fff',
    draw: (n) => (
      <>
        {(
          [
            [ace, '#b9a3ff'],
            [kit, '#ffb3d6'],
            [nova, '#9ff0dc'],
            [rook, '#ffd9a0'],
          ] as const
        ).map(([src, fill], i) => {
          const at = { x: 31 + (i % 2) * 71, y: 31 + (i >> 1) * 71, width: 67, height: 67 };
          return (
            <g key={src}>
              <rect {...at} rx={6} fill={fill} />
              <image {...at} href={src} preserveAspectRatio="xMidYMid slice" />
            </g>
          );
        })}
        <Disc x={100} y={100} r={27} fill="#fff" />
        <Word x={100} y={112} size={34 * fit(n)}>
          {n}
        </Word>
      </>
    ),
  },
  everyGold: {
    d: 'M18 26H182V174H18Z',
    ground: '#ff7a9c',
    draw: (n) => (
      <>
        <rect x={34} y={42} width={132} height={116} rx={4} fill="#fff" {...line} />
        <Disc x={100} y={91} r={43} fill="#ffc21c" />
        {[34, 27].map((r) => (
          <circle key={r} cx={100} cy={91} r={r} fill="none" stroke="#c98f00" strokeWidth={2.5} />
        ))}
        <Disc x={100} y={91} r={19} fill="#fff" />
        <Word x={100} y={101} size={28 * fit(n)}>
          {n}
        </Word>
        <Word x={100} y={152} size={15}>
          ALL GOLD
        </Word>
      </>
    ),
  },
  hours: {
    d: ROUND,
    ground: '#ffcf8f',
    draw: (n) => (
      <>
        {Array.from({ length: 11 }, (_, i) => (
          <path key={i} d="M100 32V22" {...line} transform={`rotate(${-140 + i * 28} 100 100)`} />
        ))}
        <Disc x={100} y={100} r={54} fill="#26222f" />
        <path d="M100 47V62" stroke="#ff8a5c" strokeWidth={8} strokeLinecap="round" transform="rotate(38 100 100)" />
        <Word x={100} y={113} size={48 * fit(n)} fill="#fff">
          {n}
        </Word>
        <Word x={100} y={174} size={16}>
          HOURS
        </Word>
      </>
    ),
  },
};

/** The secret ones are printed in ink that glows. */
export const SECRET_ART: Record<SecretId, Art> = {
  night: {
    d: 'M118 14A88 88 0 1 0 184 132 70 70 0 0 1 118 14Z',
    draw: () => (
      <>
        <path d="M146 40l7 16 17 2-13 12 4 17-15-9-15 9 4-17-13-12 17-2Z" fill="#fff" {...line} strokeWidth={4} />
        <Word x={62} y={104} size={22}>
          NIGHT
        </Word>
        <Word x={67} y={126} size={22}>
          SHIFT
        </Word>
      </>
    ),
  },
  encore: {
    d: ROUND,
    draw: () => (
      <>
        <path d="M46 86A56 56 0 0 1 148 74M154 114A56 56 0 0 1 52 126M152 48V80H120M48 152V120H80" fill="none" {...line} strokeWidth={11} />
        <Word x={100} y={116} size={48}>
          x3
        </Word>
      </>
    ),
  },
  photo: {
    d: 'M20 50H62L74 28H126L138 50H180V168H20Z',
    draw: () => (
      <>
        <Disc x={100} y={108} r={42} fill="#fff" />
        {Array.from({ length: 16 }, (_, i) => [i % 4, i >> 2]).map(
          ([x, y]) => (x + y) % 2 === 0 && <rect key={`${x}${y}`} x={72 + x * 14} y={80 + y * 14} width={14} height={14} fill={INK} />,
        )}
        <circle cx={160} cy={70} r={6} fill={INK} />
      </>
    ),
  },
  last: {
    d: 'M22 60L62 96 100 26 138 96 178 60 164 172H36Z',
    draw: () => (
      <>
        <circle cx={100} cy={92} r={9} fill={INK} />
        <Word x={100} y={134} size={24}>
          LAST ONE
        </Word>
        <Word x={100} y={156} size={22}>
          STANDING
        </Word>
      </>
    ),
  },
  set: {
    d: 'M16 44H184V160H16Z',
    draw: () => (
      <>
        {[0, 1, 2, 3].map((i) => (
          <path
            key={i}
            transform={`translate(${24 + i * 39} 58) scale(.19)`}
            d={STAR}
            fill="#fff"
            stroke={INK}
            strokeWidth={22}
            strokeLinejoin="round"
          />
        ))}
        <Word x={100} y={138} size={24}>
          PERFECT SET
        </Word>
      </>
    ),
  },
  top: {
    d: 'M100 10L190 70 160 186H40L10 70Z',
    draw: () => (
      <>
        <Word x={98} y={142} size={118}>
          1
        </Word>
        <Word x={100} y={170} size={19}>
          TOP SPOT
        </Word>
      </>
    ),
  },
};
