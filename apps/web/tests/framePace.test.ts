import { describe, expect, it } from 'vitest';
import { FramePace } from '../src/game/framePace';

/** Runs `seconds` of frames `period` ms apart, every `lateEvery`th one taking twice as long. */
function run(p: FramePace, from: number, seconds: number, period: number, lateEvery = 0): number {
  let now = from;
  for (let i = 1; now < from + seconds * 1000; i++) {
    now += lateEvery && i % lateEvery === 0 ? period * 2 : period;
    p.frame(now);
  }
  return now;
}

describe('the stage stepping back for the highway', () => {
  it('leaves the stage alone while frames come on time, on any screen', () => {
    for (const hz of [60, 75, 120, 144, 165]) {
      const p = new FramePace();
      run(p, 1000, 20, 1000 / hz);
      expect(p.level).toBe(0);
    }
  });
  it('steps back when several frames come late, and forward again once all is smooth', () => {
    const p = new FramePace();
    let t = run(p, 1000, 1.5, 1000 / 60, 8);
    expect(p.level).toBe(1);
    t = run(p, t, 6, 1000 / 60, 8);
    expect(p.level).toBe(3);
    t = run(p, t, 12, 1000 / 60);
    expect(p.level).toBe(2);
    run(p, t, 30, 1000 / 60);
    expect(p.level).toBe(0);
  });
  it('does not take one hitch, or a window that was hidden, for a slow card', () => {
    const p = new FramePace();
    let t = run(p, 1000, 3, 1000 / 60);
    p.frame((t += 90));
    t = run(p, t, 3, 1000 / 60);
    p.frame((t += 5000));
    run(p, t, 3, 1000 / 60);
    expect(p.level).toBe(0);
  });
});
