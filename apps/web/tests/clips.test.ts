import { describe, expect, it } from 'vitest';
import type { Chart } from '@soundwave/core/chart/types';
import { GameSession } from '@soundwave/core/game/GameSession';
import { ReplayRecorder } from '@soundwave/core/game/replay';
import { soundEnd, soundPiece } from '../src/game/videoRender';
import { bestClip, isWhole, MIN_CLIP, moveClip, runBars, runShape, streakClip } from '../src/video/clips';
import { HudAhead } from '../src/video/hudAhead';

const LENGTH = 120;
const beats = Array.from({ length: LENGTH * 2 }, (_, i) => i * 0.5);
/** A note a second; those from 40 s to 80 s are played, the others are not. */
const chart: Chart = {
  part: 'lead',
  difficulty: 'hard',
  lanes: 4,
  notes: Array.from({ length: 110 }, (_, i) => ({ t: i + 4, lane: i % 4, dur: 0, phrase: -1 })),
  beats,
  downbeats: beats.map((_, i) => i).filter((i) => i % 4 === 0),
  secondsPerBeat: 0.5,
  duration: LENGTH,
};
const rec = new ReplayRecorder(new GameSession(chart));
for (const n of chart.notes) {
  if (n.t < 40 || n.t > 80) continue;
  rec.press(n.lane, n.t);
  rec.release(n.lane, n.t + 0.05);
}
rec.end();
const inputs = rec.take();
const run = runShape(chart, inputs, LENGTH);

describe('the stretch of a replay for its video', () => {
  it('shows where notes were hit and missed', () => {
    expect(run.hits).toHaveLength(41);
    expect(run.misses).toHaveLength(69);
    const bars = runBars(run, 120);
    expect(bars[60].kind).toBe('hit');
    expect(bars[20].kind).toBe('miss');
    expect(bars[1].level).toBe(0);
    for (const b of bars) expect(b.level).toBeLessThanOrEqual(1);
  });

  it('offers the seconds that scored most, from a bar line', () => {
    const clip = bestClip(chart, run)!;
    expect(clip.to - clip.from).toBeCloseTo(30);
    // The multiplier is at its top toward the end of the streak.
    expect(clip.from).toBeGreaterThanOrEqual(48);
    expect(clip.to).toBeLessThanOrEqual(82);
    expect(clip.from % 2).toBeCloseTo(0);
    expect(bestClip(chart, runShape(chart, inputs, 25))).toBeNull();
  });

  it('offers the longest streak, whole', () => {
    const clip = streakClip(chart, run)!;
    expect(clip.from).toBeLessThan(40);
    expect(clip.from).toBeGreaterThan(35);
    expect(clip.to).toBeGreaterThan(80);
    expect(clip.to).toBeLessThan(83);
    const idle = new ReplayRecorder(new GameSession(chart));
    idle.end();
    expect(streakClip(chart, runShape(chart, idle.take(), LENGTH))).toBeNull();
  });

  it('stays inside the song and long enough as its ends are moved', () => {
    const clip = { from: 10, to: 40 };
    expect(moveClip(clip, 'from', 39, 60)).toEqual({ from: 40 - MIN_CLIP, to: 40 });
    expect(moveClip(clip, 'from', -3, 60)).toEqual({ from: 0, to: 40 });
    expect(moveClip(clip, 'to', 99, 60)).toEqual({ from: 10, to: 60 });
    expect(moveClip(clip, 'to', 0, 60)).toEqual({ from: 10, to: 10 + MIN_CLIP });
    expect(moveClip(clip, 'all', 55, 60)).toEqual({ from: 30, to: 60 });
    // A song shorter than the shortest clip is always whole.
    expect(moveClip({ from: 0, to: 3 }, 'from', 2, 3)).toEqual({ from: 0, to: 3 });
    expect(isWhole({ from: 0, to: 60 }, 60)).toBe(true);
    expect(isWhole(clip, 60)).toBe(false);
  });
});

describe('a clip of a replay', () => {
  it('starts with the score and the streak the run had by then, and says nothing of what came before', () => {
    const whole = new HudAhead(chart, inputs, LENGTH, 30);
    const frames = whole.next(30 * 80);
    const clip = new HudAhead(chart, inputs, LENGTH, 30, 60.5, 5000);
    const [first, second] = clip.next(2);
    expect(first.run).toEqual(frames.find((f) => f.t >= 60.5)!.run);
    expect(first.run.streak).toBe(21);
    expect(first).toMatchObject({ first: true, t: 60.5, now: 5000, feedback: null, beat: 'none' });
    expect(second.first).toBe(false);
  });

  it('has the song from its first moment, faded at both ends', () => {
    const rate = 100;
    // The song counts its own samples, so where a sample comes from can be read off it.
    const song = { channels: [Float32Array.from({ length: 1000 }, (_, i) => i)], sampleRate: rate };
    const sound = { ...song, leadIn: -4, end: 3, fadeIn: 0.1, fadeOut: 0.5 };
    expect(soundEnd(sound)).toBe(3);
    const first = soundPiece(sound, 0, 1);
    expect(first[0]).toBe(0);
    expect(first[5]).toBeCloseTo(405 * 0.5);
    expect(first[50]).toBe(450);
    const last = soundPiece(sound, 2, 3);
    expect(last[49]).toBe(649);
    expect(last[75]).toBeCloseTo(675 * 0.5);
    expect(last[99]).toBeCloseTo(699 * 0.02);
  });

  it('is silent before the song in a whole video, and untouched after', () => {
    const song = { channels: [Float32Array.from({ length: 300 }, () => 1), Float32Array.from({ length: 300 }, () => 2)], sampleRate: 100 };
    const sound = { ...song, leadIn: 1.5 };
    expect(soundEnd(sound)).toBe(4.5);
    const piece = soundPiece(sound, 1, 2);
    expect(piece).toHaveLength(200);
    expect([piece[49], piece[50], piece[149], piece[150]]).toEqual([0, 1, 0, 2]);
  });
});
