/** How long the frames are watched before deciding, ms. */
const WINDOW_MS = 1000;
/** Late frames in that time that call for relief. */
const LATE = 3;
/** Smooth seconds before the stage gets a step back; each time that proves too early it waits longer. */
const CALM_S = 10;
const CALM_MAX_S = 80;

/**
 * Keeps the highway smooth on a graphics card it shares with the stage (and with whatever else runs):
 * the stage draws in a worker and never sees that the highway's frames come late, so this watches
 * them on the page. When several come late within a second the stage steps back (`level`, 0 to 3: a
 * smaller picture, then fewer frames), and gets its steps back once all has been smooth for a while.
 */
export class FramePace {
  level = 0;
  private last = 0;
  private from = 0;
  private late = 0;
  private smooth = 0;
  private calm = CALM_S;
  /** The screen's own time between two frames, ms: the shortest usual one seen. */
  private period = 1000 / 60;

  reset() {
    this.level = this.last = this.from = this.late = this.smooth = 0;
    this.calm = CALM_S;
  }

  /** One frame at `now` (ms). True when `level` has changed. */
  frame(now: number): boolean {
    const dt = now - this.last;
    this.last = now;
    // The first one, or back from a hidden window: says nothing about the card.
    if (dt > 400 || dt <= 0) {
      this.from = now;
      this.late = 0;
      return false;
    }
    // Follows a faster screen quickly, and a slower one only over many frames, so late frames never pass for the screen's own.
    this.period += (dt - this.period) * (dt < this.period ? 0.1 : dt < this.period * 1.3 ? 0.02 : 0);
    if (dt > this.period * 1.6) this.late++;
    if (now - this.from < WINDOW_MS) return false;
    const bad = this.late >= LATE;
    this.smooth = this.late ? 0 : this.smooth + (now - this.from) / 1000;
    this.from = now;
    this.late = 0;
    if (bad && this.level < 3) {
      // Straight after a step was given back: that was too early, so the next one waits longer.
      if (this.gaveBack) this.calm = Math.min(CALM_MAX_S, this.calm * 2);
      this.gaveBack = false;
      this.level++;
      return true;
    }
    if (this.level && this.smooth >= this.calm) {
      this.smooth = 0;
      this.level--;
      this.gaveBack = true;
      return true;
    }
    return false;
  }
  private gaveBack = false;
}
