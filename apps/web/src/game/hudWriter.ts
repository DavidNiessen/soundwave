/**
 * Writes a run onto the HUD's elements (see ui/PlayHud). The game and a replay's video (video/hudFilm)
 * both go through this, so the video's HUD is the game's own.
 */
import type { Chart } from '@soundwave/core/chart/types';
import { barsLeft, findBreaks, type Break } from './breaks';
import type { GameSession } from '@soundwave/core/game/GameSession';
import { WINDOWS } from '@soundwave/core/game/judge';
import { GOLD_STARS, MAX_MULTIPLIER, multiplierFor, STREAK_PER_MULTIPLIER } from '@soundwave/core/game/scoring';
import type { Beat } from './showPulse';

export interface HudRefs {
  score: HTMLElement;
  /** The multiplier's card, the fill that rises over it, and the flash of a step up. */
  dial: HTMLElement;
  dialFill: HTMLElement;
  dialFlash: HTMLElement;
  /** Its number, once on the card and once on the fill. */
  multipliers: HTMLElement[];
  /** The five stars' container; each child is one star. */
  stars: HTMLElement;
  /** The song's timeline (takes --song-p and --segments) and the time left beside it. */
  timeline: HTMLElement;
  remaining: HTMLElement;
  /** The tag that says how the last note was hit, the word on it, and the streak above it. */
  feedback: HTMLElement;
  feedbackWord: HTMLElement;
  streak: HTMLElement;
  root: HTMLElement;
  /** One label per lane, positioned under its strike pad. */
  keys: HTMLElement[];
  /** The layer that takes touches for the lanes. */
  touchLayer: HTMLElement;
  /** The overdrive meter, which is also the button that starts overdrive. */
  overdriveButton: HTMLElement;
  /** The lit part of that meter. */
  overdriveFill: HTMLElement;
  /** Countdown shown during long breaks: the root, its number and its ring. */
  breakTimer: HTMLElement;
  breakNumber: HTMLElement;
  breakRing: SVGCircleElement;
}

/** What the HUD shows of a run: a session has it all, and it can be sent from a worker. */
export type HudRun = Pick<
  GameSession,
  'score' | 'multiplier' | 'streak' | 'overdrive' | 'overdriveActive' | 'progressStars' | 'nextStarProgress'
>;

/** Where the highway stands, CSS pixels: the middle of its strike line, a lane's width and all lanes'. */
export interface HudPlace {
  x: number;
  y: number;
  laneW: number;
  width: number;
}

export class HudWriter {
  private cache = {
    score: -1,
    mult: -1,
    level: -1,
    streak: -1,
    od: -1,
    stars: -1,
    starP: -1,
    odActive: false,
    breakSec: -1,
    songP: -1,
    left: -1,
  };
  /** The overdrive meter as it is drawn, and the song time it was drawn at. */
  private readonly meter = { level: 0, t: 0 };
  private readonly breaks: Break[];
  private feedbackTimer = 0;

  constructor(
    private readonly hud: HudRefs,
    private readonly chart: Chart,
    /** Song times of the bars, for the break countdown. */
    private readonly barTimes: number[],
    /** Its animations are moved by a video's clock, so nothing here may go by the real one. */
    private readonly filmed = false,
  ) {
    this.breaks = findBreaks(chart);
    const shape = timelineShape(chart);
    if (shape) hud.timeline.style.setProperty('--segments', shape);
  }

  dispose() {
    clearTimeout(this.feedbackTimer);
  }

  /** Tells the HUD where the highway is: on the play screen itself, so the highway canvas can read it as well. */
  place(p: HudPlace) {
    const root = (this.hud.root.parentElement ?? this.hud.root).style;
    root.setProperty('--hw-x', `${p.x.toFixed(1)}px`);
    root.setProperty('--hw-y', `${p.y.toFixed(1)}px`);
    root.setProperty('--lane-w', `${p.laneW.toFixed(1)}px`);
    root.setProperty('--hw-w', `${p.width.toFixed(1)}px`);
  }

  /** The highway leaves for an interlude, and the deck's controls with it (see .hud.interlude). */
  interlude(on: boolean) {
    this.hud.root.classList.toggle('interlude', on);
  }

  /** A Showdown hit holds the multiplier down (see .hud.drained). */
  drained(on: boolean) {
    this.hud.root.classList.toggle('drained', on);
  }

  /** Everything is written afresh with the next update: the run jumped. */
  reset(overdriveActive: boolean) {
    this.hud.feedback.classList.remove('pop');
    this.hud.breakTimer.classList.remove('on', 'final', 'leaving');
    for (const k of Object.keys(this.cache) as (keyof typeof this.cache)[]) if (k !== 'odActive') this.cache[k] = -1;
    this.cache.odActive = !overdriveActive;
  }

  /**
   * Shows how the last note went on the tag beside the strike line. `delta` (seconds, negative =
   * early) moves the bar in the tag's little target above or below its middle.
   */
  feedback(text: string, kind: string, delta?: number) {
    const el = this.hud.feedback;
    this.hud.feedbackWord.textContent = text;
    el.dataset.kind = kind;
    if (delta === undefined) delete el.dataset.timing;
    else {
      // A perfect hit sits dead centre. Anything else is shown clearly off it, further the later or
      // earlier it was, so early and late can be told apart at a glance.
      const on = kind === 'perfect';
      el.dataset.timing = on ? 'on' : delta < 0 ? 'early' : 'late';
      const off = on ? 0 : Math.sign(delta || 1) * Math.min(1, 0.45 + 0.55 * (Math.abs(delta) / WINDOWS.good));
      el.style.setProperty('--off', off.toFixed(2));
    }
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
    if (this.filmed) return;
    clearTimeout(this.feedbackTimer);
    this.feedbackTimer = window.setTimeout(() => el.classList.remove('pop'), 1150);
  }

  /**
   * The overdrive meter, in every frame and in full precision: it runs out over many seconds, where
   * steps of a percent are seen. A phrase's reward fills up over a moment instead of jumping there.
   */
  private drawMeter(level: number, t: number) {
    const m = this.meter;
    const dt = t - m.t;
    m.t = t;
    // Afresh (cache.od is -1 at the start and after a jump in a replay), it stands where it is.
    const rises = level > m.level && this.cache.od >= 0 && dt >= 0;
    let next = rises ? m.level + (level - m.level) * (1 - Math.exp(-dt * 12)) : level;
    if (Math.abs(level - next) < 0.001) next = level;
    if (next === m.level) return;
    m.level = next;
    this.hud.overdriveFill.style.transform = `scaleX(${next.toFixed(5)})`;
  }

  /** Shows the run at song time `t`; `beat` passed in this frame. Only what changed is written. */
  update(s: HudRun, t: number, beat: Beat, { countdown, strike }: { countdown: boolean; strike: boolean }) {
    const c = this.cache;
    const score = Math.round(s.score);
    if (score !== c.score) {
      this.hud.score.textContent = score.toLocaleString();
    }
    const mult = s.multiplier;
    if (mult !== c.mult) {
      for (const el of this.hud.multipliers) el.textContent = String(mult);
    }
    const level = multiplierFor(s.streak);
    if (s.streak !== c.streak) {
      // The multiplier's card fills as the streak nears the next step (and stays full at the top one).
      const top = level >= MAX_MULTIPLIER;
      // At a step it starts over at once, under the flash, instead of draining.
      this.hud.dialFill.style.transition = c.level === -1 || level > c.level ? 'none' : '';
      this.hud.root.style.setProperty('--streak-p', top ? '1' : ((s.streak % STREAK_PER_MULTIPLIER) / STREAK_PER_MULTIPLIER).toFixed(2));
      this.hud.streak.textContent = String(s.streak);
      if (level !== c.level) {
        this.hud.dial.dataset.level = String(level);
        if (c.level !== -1 && !reducedMotion()) {
          if (level > c.level) dialUp(this.hud, !top);
          else dialDown(this.hud.dial);
        }
      }
    }
    const od = Math.round(s.overdrive * 100);
    this.drawMeter(s.overdrive, t);
    // Both together, so that the card is never in two states at once as overdrive starts.
    if (od !== c.od || s.overdriveActive !== c.odActive) {
      this.hud.root.classList.toggle('overdrive', s.overdriveActive);
      this.hud.root.classList.toggle('od-ready', od >= 25 && !s.overdriveActive);
      // In a Showdown the meter is the Strike's charge too: a quarter of it is a Strike ready.
      this.hud.root.classList.toggle('strike-ready', strike && od >= 25 && !s.overdriveActive);
    }
    const stars = s.progressStars;
    if (stars !== c.stars) {
      this.hud.stars.dataset.count = String(stars);
      Array.from(this.hud.stars.children).forEach((el, i) => {
        (el as HTMLElement).dataset.state = stars >= GOLD_STARS ? 'gold' : i < stars ? 'on' : i === stars ? 'next' : 'off';
      });
    }
    const starP = Math.round(s.nextStarProgress * 50) / 50;
    if (starP !== c.starP) this.hud.stars.style.setProperty('--star-p', String(starP));
    const songP = Math.round(Math.max(0, Math.min(1, t / this.chart.duration)) * 1000) / 1000;
    if (songP !== c.songP) this.hud.timeline.style.setProperty('--song-p', String(songP));
    const left = Math.max(0, Math.ceil(this.chart.duration - Math.max(0, t)));
    if (left !== c.left) this.hud.remaining.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    this.updateBreak(t, beat, countdown);
    Object.assign(c, { score, mult, level, streak: s.streak, od, stars, starP, odActive: s.overdriveActive, songP, left });
  }

  /**
   * The break countdown: bars left until the next note, with a ring that drains until the note is
   * due. It holds still; on every beat its ring breathes a little, the same each time; on every bar line the new number rolls up into place
   * as the old one rolls away, and a ripple runs out from the ring. It takes its last two beats to
   * leave, gone just before the notes kick in.
   */
  private updateBreak(t: number, beat: Beat, countdown: boolean) {
    const b = countdown ? this.breaks.find((x) => t >= x.from && t < x.to) : undefined;
    const el = this.hud.breakTimer;
    const c = this.cache;
    if (!b) {
      if (c.breakSec !== -1) {
        el.classList.remove('on', 'final', 'leaving');
        c.breakSec = -1;
      }
      return;
    }
    this.hud.breakRing.style.strokeDashoffset = String(1 - Math.max(0, Math.min(1, (b.to - t) / (b.to - b.from))));
    // The last two beats of the countdown are spent going, within reason.
    const fade = Math.max(0.7, Math.min(1.5, this.chart.secondsPerBeat * 2));
    const leaving = t >= b.to - fade;
    if (leaving && !el.classList.contains('leaving')) el.style.setProperty('--break-fade', `${fade.toFixed(2)}s`);
    el.classList.toggle('leaving', leaving);
    const moving = !leaving && !reducedMotion();
    // Without a bar grid, fall back to seconds.
    const bars = this.barTimes.length > 1 ? barsLeft(t, b.next, this.barTimes) : Math.max(1, Math.ceil(b.next - t));
    if (bars === c.breakSec) {
      if (beat !== 'none' && moving) breakBeat(this.hud.breakRing);
      return;
    }
    const first = c.breakSec === -1;
    const was = this.hud.breakNumber.textContent ?? '';
    c.breakSec = bars;
    this.hud.breakNumber.textContent = String(bars);
    el.classList.add('on');
    el.classList.toggle('final', bars <= 1);
    if (!first && moving) breakBar(el, this.hud.breakNumber, this.hud.breakRing, was);
  }
}

/**
 * A song's timeline as a CSS mask: thick where there are notes to play, a thin line through every
 * longer stretch without any (the intro, a break, the fade-out). Null for a song of no length.
 */
export function timelineShape(chart: Chart, length = chart.duration): string | null {
  const d = length;
  if (!(d > 0)) return null;
  const min = Math.max(4, d * 0.02);
  const pct = (t: number) => `${((Math.min(d, Math.max(0, t)) / d) * 100).toFixed(2)}%`;
  let css = 'linear-gradient(to right';
  let free = 0;
  let from = 0;
  const quiet = (a: number, b: number) => {
    if (b - a < min) return;
    css += `, #000 ${pct(from)} ${pct(a)}, transparent ${pct(a)} ${pct(b)}`;
    from = b;
  };
  for (const n of chart.notes) {
    quiet(free, n.t);
    free = Math.max(free, n.t + n.dur);
  }
  quiet(free, d);
  return `${css}, #000 ${pct(from)} 100%)`;
}

export function reducedMotion(): boolean {
  const m = document.documentElement.dataset.motion;
  return m === 'reduced' || (m !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

/** The multiplier went up: its number pops, and the full card fades to show the next one, empty. */
function dialUp(hud: HudRefs, flash: boolean) {
  for (const el of hud.multipliers) {
    el.parentElement!.animate([{ transform: 'scale(1.25)' }, { transform: 'none' }], {
      duration: 220,
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
    });
  }
  if (flash) hud.dialFlash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: 'ease-out' });
}

/** The streak broke and took the multiplier with it: the card dips once (on top of where it is placed). */
function dialDown(dial: HTMLElement) {
  dial.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(0.35rem)', offset: 0.35 }, { transform: 'translateY(0)' }], {
    duration: 260,
    easing: 'ease-out',
    composite: 'add',
  });
}

/**
 * A beat in a break: the ring breathes out a little and brightens, then eases back. The same on
 * every beat, loud or quiet, and on the ring alone (`scale`, apart from the ring's own turn), so it
 * never pulls at the timer's place or its number.
 */
function breakBeat(fill: SVGCircleElement) {
  fill.ownerSVGElement?.animate(
    [
      { scale: 1, opacity: 1 },
      { scale: 1.03, opacity: 1, offset: 0.18 },
      { scale: 1, opacity: 1 },
    ],
    { duration: 480, easing: 'cubic-bezier(0.25, 0.6, 0.35, 1)' },
  );
  fill.animate(
    [
      { filter: 'drop-shadow(0 0 8px currentColor) brightness(1)' },
      { filter: 'drop-shadow(0 0 14px currentColor) brightness(1.25)', offset: 0.18 },
      { filter: 'drop-shadow(0 0 8px currentColor) brightness(1)' },
    ],
    { duration: 480, easing: 'ease-out' },
  );
}

/**
 * A bar line in a break: like a counter, the old number rolls up out of the ring's window as the
 * new one rolls up in after it (together, one number's height apart, so they never overlap); the
 * ring lights up and a thin ripple runs out from it.
 */
function breakBar(timer: HTMLElement, num: HTMLElement, fill: SVGCircleElement, was: string) {
  // Far enough that the next number waits wholly out of sight below the window.
  const step = '125%';
  const roll = { duration: 460, easing: 'cubic-bezier(0.6, 0, 0.2, 1)' };
  num.animate([{ transform: `translateY(${step})` }, { transform: 'none' }], roll);
  if (was) {
    const ghost = num.cloneNode() as HTMLElement;
    ghost.textContent = was;
    ghost.classList.add('ghost');
    ghost.setAttribute('aria-hidden', 'true');
    num.after(ghost);
    // It fades as it goes, so its tail does not linger at the top edge as the roll eases out.
    ghost
      .animate(
        [
          { transform: 'none', opacity: 1 },
          { opacity: 1, offset: 0.45 },
          { transform: `translateY(-${step})`, opacity: 0 },
        ],
        { ...roll, fill: 'forwards' },
      )
      .finished.then(
        () => ghost.remove(),
        () => ghost.remove(),
      );
  }
  fill.animate(
    [
      { filter: 'drop-shadow(0 0 8px currentColor) brightness(1)' },
      { filter: 'drop-shadow(0 0 20px currentColor) brightness(1.5)', offset: 0.2 },
      { filter: 'drop-shadow(0 0 8px currentColor) brightness(1)' },
    ],
    { duration: 700, easing: 'ease-out' },
  );
  timer.animate(
    [
      { transform: 'scale(1)', opacity: 0.7 },
      { transform: 'scale(1.28)', opacity: 0 },
    ],
    { duration: 800, easing: 'cubic-bezier(0.2, 0.6, 0.3, 1)', pseudoElement: '::before' },
  );
}
