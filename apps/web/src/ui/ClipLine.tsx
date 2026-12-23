/**
 * The song's timeline when a replay's video is set up: how the run went as bars, and the stretch
 * that goes into the video between two handles. The handles and the stretch itself are dragged, or
 * moved with left and right while they have the focus.
 */
import { useEffect, useMemo, useRef } from 'react';
import type { VideoClip } from '../game/videoExport';
import { NAV_EVENT, type Dir } from '../input/menuNav';
import { isWhole, moveClip, type RunBar } from '../video/clips';
import { clock } from './ReplayScreen';

export type ClipPart = 'from' | 'to' | 'all';

const PARTS: ClipPart[] = ['from', 'all', 'to'];
const NAME: Record<ClipPart, string> = { from: 'Where the clip starts', all: 'The whole clip', to: 'Where the clip ends' };

/** How far a press of left or right goes, seconds, and how far once it is held. */
const NUDGE = 1;
const NUDGE_HELD = 4;
/** How long a clip is that a press on the whole song starts, seconds. */
const FRESH = 30;

interface Props {
  bars: RunBar[];
  clip: VideoClip;
  length: number;
  disabled: boolean;
  onMove(clip: VideoClip, part: ClipPart): void;
}

/** The bars, once dim and once in full: only the full ones are cut to the clip, so a drag redraws nothing. */
function Bars({ bars, className }: { bars: RunBar[]; className?: string }) {
  return (
    <svg className={className} viewBox={`0 0 ${bars.length} 100`} preserveAspectRatio="none" aria-hidden>
      {bars.map((b, i) => {
        const h = 6 + b.level * 80;
        return <rect key={i} className={b.kind} x={i + 0.14} width={0.72} y={50 - h / 2} height={h} />;
      })}
    </svg>
  );
}

export function ClipLine({ bars, clip, length, disabled, onMove }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const now = useRef({ clip, length, disabled, onMove });
  now.current = { clip, length, disabled, onMove };
  const pct = (t: number) => `${((t / length) * 100).toFixed(3)}%`;

  // Left and right move the handle in focus; up and down still leave the timeline.
  useEffect(() => {
    const el = ref.current!;
    let last = 0;
    let run = 0;
    const nav = (e: Event) => {
      const dir = (e as CustomEvent<{ dir: Dir }>).detail.dir;
      const part = (e.target as HTMLElement).dataset.part as ClipPart | undefined;
      if (!part || (dir !== 'left' && dir !== 'right')) return;
      e.preventDefault();
      const s = now.current;
      if (s.disabled) return;
      const t = performance.now();
      run = t - last < 250 ? run + 1 : 0;
      last = t;
      const by = (dir === 'left' ? -1 : 1) * (run > 6 ? NUDGE_HELD : NUDGE);
      s.onMove(moveClip(s.clip, part, (part === 'to' ? s.clip.to : s.clip.from) + by, s.length), part);
    };
    el.addEventListener(NAV_EVENT, nav);
    return () => el.removeEventListener(NAV_EVENT, nav);
  }, []);

  const drag = useRef<{ id: number; part: ClipPart; off: number } | null>(null);
  const timeAt = (x: number) => {
    const r = ref.current!.getBoundingClientRect();
    return ((x - r.left) / Math.max(1, r.width)) * length;
  };
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button > 0) return;
    const t = timeAt(e.clientX);
    let part = (e.target as HTMLElement).closest<HTMLElement>('[data-part]')?.dataset.part as ClipPart | undefined;
    // Nothing is cut yet, so there is nothing to slide: a press starts a clip there.
    if (part === 'all' && isWhole(clip, length) && length > FRESH) {
      const from = Math.max(0, Math.min(length - FRESH, t - FRESH / 2));
      drag.current = { id: e.pointerId, part, off: t - from };
      e.currentTarget.setPointerCapture(e.pointerId);
      onMove({ from, to: from + FRESH }, part);
      return e.preventDefault();
    }
    // A press beside the clip takes the handle nearer to it there.
    if (!part) part = Math.abs(t - clip.from) < Math.abs(t - clip.to) ? 'from' : 'to';
    const at = part === 'to' ? clip.to : clip.from;
    const held = (e.target as HTMLElement).closest('[data-part]') !== null;
    drag.current = { id: e.pointerId, part, off: held ? t - at : 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    ref.current!.querySelector<HTMLElement>(`[data-part='${part}']`)!.focus({ preventScroll: true });
    if (!held) onMove(moveClip(clip, part, t, length), part);
    e.preventDefault();
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d?.id !== e.pointerId) return;
    onMove(moveClip(clip, d.part, timeAt(e.clientX) - d.off, length), d.part);
  };
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  /** Confirm goes from one handle to the next: left and right are taken by the handle itself. */
  const next = (part: ClipPart) => {
    const to = PARTS[(PARTS.indexOf(part) + 1) % PARTS.length];
    ref.current!.querySelector<HTMLElement>(`[data-part='${to}']`)!.focus({ preventScroll: true });
  };
  const slider = (part: ClipPart) => {
    const t = part === 'to' ? clip.to : clip.from;
    return {
      role: 'slider',
      tabIndex: disabled ? -1 : 0,
      'data-part': part,
      'data-sfx': 'none',
      'aria-label': NAME[part],
      'aria-disabled': disabled,
      'aria-valuemin': 0,
      'aria-valuemax': Math.round(length),
      'aria-valuenow': Math.round(t),
      'aria-valuetext': part === 'all' ? `${clock(clip.from)} to ${clock(clip.to)}` : clock(t),
      // A controller's confirm presses it; a mouse's click is the end of a drag.
      onClick: (e: React.MouseEvent) => e.detail === 0 && next(part),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key !== 'Enter' || e.repeat) return;
        e.preventDefault();
        next(part);
      },
    };
  };
  const dim = useMemo(() => <Bars bars={bars} className="dim" />, [bars]);
  const lit = useMemo(() => <Bars bars={bars} />, [bars]);

  return (
    <div
      ref={ref}
      className={`clip-line ${disabled ? 'off' : ''}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      {dim}
      <div className="clip-lit" style={{ clipPath: `inset(0 ${pct(length - clip.to)} 0 ${pct(clip.from)})` }}>
        {lit}
      </div>
      <div className="clip-frame" style={{ left: pct(clip.from), right: pct(length - clip.to) }}>
        <div className="clip-end from" {...slider('from')} />
        <div className="clip-body" {...slider('all')} />
        <div className="clip-end to" {...slider('to')} />
      </div>
    </div>
  );
}
