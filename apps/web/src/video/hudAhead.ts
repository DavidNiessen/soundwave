/**
 * What the HUD shows in the frames of a replay's video, worked out ahead of drawing them: the page
 * pictures the HUD many frames at a time (see hudFilm), so the run is played back once more, on its
 * own, for the HUD alone.
 */
import type { Chart } from '@soundwave/core/chart/types';
import { findBreaks, highwayAway, interludes } from '../game/breaks';
import { ReplayPlayback, showdownMarks, type ReplayInputs } from '@soundwave/core/game/replay';
import { feedbackFor, ShowPulse } from '../game/showPulse';
import { REPLAY_START } from '../game/timing';
import type { HudFrame } from './protocol';

export class HudAhead {
  private readonly playback: ReplayPlayback;
  private readonly show: ShowPulse;
  private readonly breaks;
  private readonly hits;
  private said: HudFrame['feedback'] = null;
  private playing = true;
  private i = 0;

  constructor(
    private readonly chart: Chart,
    inputs: ReplayInputs,
    private readonly songLength: number,
    private readonly fps: number,
    /** Song time of the first frame, and the video's clock there (ms). */
    private readonly from = REPLAY_START,
    private readonly clock = 0,
  ) {
    this.playback = new ReplayPlayback(chart, inputs);
    // What went before the first frame is in the score, and said by nothing on screen.
    this.playback.advance(from);
    this.show = new ShowPulse(chart, clock);
    this.show.from(from);
    this.breaks = interludes(findBreaks(chart));
    this.hits = showdownMarks(inputs).hits;
    this.playback.session.on((e) => {
      this.said = feedbackFor(e) ?? this.said;
    });
  }

  /** The next `count` frames. */
  next(count: number): HudFrame[] {
    return Array.from({ length: count }, () => this.frame());
  }

  private frame(): HudFrame {
    const t = this.from + this.i / this.fps;
    const now = this.clock + (this.i * 1000) / this.fps;
    this.i++;
    this.said = null;
    if (this.playing) {
      this.playback.advance(t);
      if (t > this.chart.duration + 0.5 && t > this.songLength) {
        this.playback.finish();
        this.playing = false;
      }
    }
    const s = this.playback.session;
    return {
      first: this.i === 1,
      t,
      now,
      beat: this.show.frame(t, now, s.overdriveActive, false).beat,
      run: {
        score: s.score,
        multiplier: s.multiplier,
        streak: s.streak,
        overdrive: s.overdrive,
        overdriveActive: s.overdriveActive,
        progressStars: s.progressStars,
        nextStarProgress: s.nextStarProgress,
      },
      playing: this.playing,
      feedback: this.said,
      interlude: this.playing && highwayAway(t, this.breaks) > 0.5,
      drained: this.hits.some(([a, b]) => t >= a && t < b),
    };
  }
}
