import { useEffect, useRef, useState } from 'react';
import { getEngine } from '../audio/engine';
import { holdMenuMusic } from '../audio/menuMusic';
import { useInputMode } from '../input/inputMode';
import { backInput, confirmInput, pads, PAUSE_INPUT, styleFor } from '../input/pads';
import { useGlyphStyle } from '../input/usePads';
import { Hint, useActions } from './actions';
import { PageBack } from './PageHead';

const BPM = 100;
const SPB = 60 / BPM;
/** Clicks that only count in, in a higher tone. */
const LEAD = 4;
const CLICKS = 40;
/** How many taps the offset is made of. */
const TAPS = 8;
/** How far off its click a tap may be, in seconds: further, and it was not meant for one. */
const REACH = 0.25;
/** A tap this far from the middle one stands at the end of the early and late strip, in ms. */
const SPREAD = 90;
/** Starting over on a controller; the confirm button uses the offset. */
const AGAIN_PAD = 'b2';

function metronome(ctx: BaseAudioContext): AudioBuffer {
  const len = Math.ceil((CLICKS + LEAD + 1) * SPB * ctx.sampleRate);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let b = 0; b < CLICKS + LEAD; b++) {
    const s0 = Math.floor(b * SPB * ctx.sampleRate);
    const f = b < LEAD ? 1500 : 1000;
    for (let i = 0; i < 0.05 * ctx.sampleRate && s0 + i < len; i++) {
      const t = i / ctx.sampleRate;
      d[s0 + i] = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 60) * 0.8;
    }
  }
  return buf;
}

/** The middle tap, in ms: one tap that went wrong does not move it. */
const middle = (taps: number[]) => {
  const sorted = [...taps].sort((a, b) => a - b);
  return sorted.length ? Math.round(sorted[Math.floor(sorted.length / 2)] * 1000) : null;
};

/** Tap along to a click track; the median tap error becomes the audio offset. */
export function Calibration({ onDone }: { onDone(offsetMs: number | null): void }) {
  const [taps, setTaps] = useState<number[]>([]);
  const [beat, setBeat] = useState(-LEAD);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const run = useRef<{ tap(at: number): void; again(): void; use(): void; cancel(): void } | null>(null);

  useEffect(() => {
    const engine = getEngine();
    const releaseMusic = holdMenuMusic();
    const prevOffset = engine.offset;
    let taken: number[] = [];
    engine.offset = 0;
    engine.load(metronome(engine.ctx));
    const start = () => {
      taken = [];
      setTaps([]);
      void engine.play(0, 0.1);
    };
    start();
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (taken.length >= TAPS) return;
      const now = engine.time();
      setBeat(Math.floor(now / SPB) - LEAD);
      // Out of clicks before there were enough taps: they begin again, and the taps so far stay.
      if (now > (CLICKS + LEAD) * SPB + 0.3) void engine.play(0, 0.1);
    };
    loop();
    const finish = (ms: number | null) => {
      cancelAnimationFrame(raf);
      engine.stop();
      engine.offset = prevOffset;
      doneRef.current(ms);
    };
    const me = {
      tap(at: number) {
        if (taken.length >= TAPS) return;
        const t = engine.time(at);
        const idx = Math.round(t / SPB);
        if (idx < LEAD || idx >= CLICKS + LEAD) return;
        const err = t - idx * SPB;
        if (Math.abs(err) > REACH) return;
        taken = [...taken, err];
        setTaps(taken);
        if (taken.length >= TAPS) engine.stop();
      },
      again: start,
      use: () => taken.length >= TAPS && finish(middle(taken)),
      cancel: () => finish(null),
    };
    run.current = me;
    // Every key is a tap until there are enough, but for the way out and starting over.
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Tab') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') me.cancel();
      else if (e.code === 'KeyR') me.again();
      else if (taken.length < TAPS) me.tap(e.timeStamp);
      else if (e.code === 'Enter') me.use();
    };
    // On a controller too: its back button (or its menu button) cancels, every other button is a tap.
    const releasePad = pads.capture((e) => {
      if (!e.down) return true;
      const style = styleFor(pads.snapshot().family);
      if (e.input === PAUSE_INPUT || e.input === backInput(style)) me.cancel();
      else if (taken.length < TAPS) me.tap(e.t);
      else if (e.input === confirmInput(style)) me.use();
      else if (e.input === AGAIN_PAD) me.again();
      return true;
    });
    window.addEventListener('keydown', onKey, true);
    return () => {
      releasePad();
      releaseMusic();
      window.removeEventListener('keydown', onKey, true);
      cancelAnimationFrame(raf);
      engine.stop();
      engine.offset = prevOffset;
    };
  }, []);

  const mode = useInputMode();
  const style = useGlyphStyle('auto');
  const hints = { mode, style };
  const median = middle(taps);
  const left = TAPS - taps.length;
  const how = mode === 'touch' ? 'Tap here on every click.' : mode === 'pad' ? 'Any button on every click.' : 'Any key, or a click here.';
  // No bar actions while the clicks run: every key and button is a tap.
  useActions([]);
  // The page takes the focus while it is open (the button that opened it is not left lit behind
  // it), and gives it back after.
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    page.current?.focus({ preventScroll: true });
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div className="overlay page calib-page" data-modal>
      <div ref={page} className="dialog" role="dialog" aria-modal="true" aria-label="Calibrate" tabIndex={-1} data-ring="none">
        <header className="page-head sub-head">
          <PageBack hints={hints} onBack={() => run.current?.cancel()} label="Back without saving" />
          <h1 className="page-title">Calibrate</h1>
        </header>
        <div className="panes">
          <button
            type="button"
            className="calib-pad"
            data-sfx="none"
            data-ring="none"
            tabIndex={-1}
            onPointerDown={(e) => run.current?.tap(e.timeStamp)}
          >
            <span className="calib-title">{left ? 'Tap on the beat' : 'Got it'}</span>
            <span className="calib-bars" aria-hidden>
              {Array.from({ length: TAPS }, (_, i) => (
                <span key={i} className={i < taps.length ? 'on' : ''} />
              ))}
            </span>
            <span className="calib-how" role="status">
              {left > 0 && <Hint kbd="Space" pad={confirmInput(style)} {...hints} />}
              {!left
                ? 'Use this offset, or start over to try again'
                : !taps.length && beat < 0
                  ? `Get ready, ${-beat}`
                  : `${how} ${left} to go`}
            </span>
          </button>
          <section className="pane light calib-side">
            <h2 className="pane-title">Your timing</h2>
            <p>Tap eight times with the clicks you hear. Close your eyes if that helps: what you see is not timed here.</p>
            <div className="soft-box">
              <span className="dim">Audio offset</span>
              <span className="calib-ms">{median === null ? 'Tap' : `${median} ms`}</span>
            </div>
            <div className="soft-box calib-strip" aria-hidden>
              <span className="mid" />
              {taps.map((t, i) => (
                <span
                  key={i}
                  className="dot"
                  style={{ left: `${50 + 46 * Math.max(-1, Math.min(1, (t * 1000 - (median ?? 0)) / SPREAD))}%` }}
                />
              ))}
              <span className="early">Early</span>
              <span className="late">Late</span>
            </div>
            <span className="grow" />
            <button type="button" className="btn wide" data-sfx="back" onClick={() => run.current?.again()}>
              Start over
              <Hint kbd="KeyR" pad={AGAIN_PAD} {...hints} />
            </button>
            <button type="button" className="btn primary big wide" disabled={left > 0} onClick={() => run.current?.use()}>
              Use this offset
              <Hint kbd="Enter" pad={confirmInput(style)} {...hints} />
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
