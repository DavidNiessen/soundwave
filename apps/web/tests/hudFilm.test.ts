import { describe, expect, it } from 'vitest';
import type { Chart } from '@soundwave/core/chart/types';
import { GameSession } from '@soundwave/core/game/GameSession';
import { ReplayRecorder } from '@soundwave/core/game/replay';
import { REPLAY_START } from '../src/game/timing';
import { highwaySharpness, videoScreen, videoSize, type VideoQuality } from '../src/game/videoExport';
import { HudAhead } from '../src/video/hudAhead';
import { absoluteUrls, escapeXml, fontCovers, mentionsAny, viewportToPixels } from '../src/video/hudStyles';

describe('the HUD’s styles for a picture', () => {
  it('keep the rules that name one of its classes, or none at all', () => {
    const known = new Set(['hud', 'hud-od']);
    expect(mentionsAny('.hud:not(.od-ready) .hud-od', known)).toBe(true);
    expect(mentionsAny(":root[data-input='touch'] button", known)).toBe(true);
    expect(mentionsAny('.library .song', known)).toBe(false);
    expect(mentionsAny(".library [title='.hud']", known)).toBe(false);
  });

  it('take shares of the window as pixels, and leave everything else', () => {
    expect(viewportToPixels('width: clamp(120px, 13vw, 190px); top: -2.5dvh', 1920, 1080)).toBe(
      'width: clamp(120px, 249.6px, 190px); top: -27px',
    );
    expect(viewportToPixels('.w-13vw { font-size: 48cqw; margin: 1rem }', 1920, 1080)).toBe('.w-13vw { font-size: 48cqw; margin: 1rem }');
  });

  it('address files from anywhere, and write text into a picture', () => {
    expect(absoluteUrls('src: url(./a.woff2)', 'https://x.test/css/s.css')).toBe('src: url("https://x.test/css/a.woff2")');
    expect(absoluteUrls('src: url("data:font/woff2;base64,AA")', 'https://x.test/')).toBe('src: url("data:font/woff2;base64,AA")');
    expect(escapeXml('a < "b" & c')).toBe('a &lt; &quot;b&quot; &amp; c');
  });

  it('carry a typeface only when it has a letter of the text', () => {
    expect(fontCovers('U+0000-00FF, U+0131', 'Song')).toBe(true);
    expect(fontCovers('U+0100-02BA', 'Song')).toBe(false);
    expect(fontCovers('U+0100-02BA', 'Śnieg')).toBe(true);
    expect(fontCovers('', '音')).toBe(true);
  });
});

describe('the HUD of a video, worked out ahead', () => {
  const beats = Array.from({ length: 40 }, (_, i) => i * 0.5);
  const chart: Chart = {
    part: 'lead',
    difficulty: 'hard',
    lanes: 4,
    notes: [1, 2, 3, 14].map((t, i) => ({ t, lane: i % 4, dur: 0, phrase: -1 })),
    beats,
    downbeats: [0, 4, 8, 12, 16, 20, 24, 28, 32, 36],
    secondsPerBeat: 0.5,
    duration: 16,
  };
  const rec = new ReplayRecorder(new GameSession(chart));
  for (const n of chart.notes.slice(0, 2)) {
    rec.press(n.lane, n.t);
    rec.release(n.lane, n.t + 0.05);
  }
  rec.end();
  const inputs = rec.take();

  it('follows the run frame by frame, the same whatever the reels’ length', () => {
    const a = new HudAhead(chart, inputs, 16, 30);
    const b = new HudAhead(chart, inputs, 16, 30);
    const frames = a.next(600);
    expect(Array.from({ length: 30 }, () => b.next(20)).flat()).toEqual(frames);
    const at = (t: number) => frames[Math.round((t - REPLAY_START) * 30)];
    expect(at(0.5).run.score).toBe(0);
    expect(at(2.5).run.streak).toBe(2);
    expect(frames.filter((f) => f.feedback?.kind === 'perfect')).toHaveLength(2);
    expect(frames.filter((f) => f.feedback?.kind === 'miss')).toHaveLength(2);
    // The long break in the middle is an interlude; after the song nothing counts down any more.
    expect(at(8).interlude).toBe(true);
    expect(at(2).interlude).toBe(false);
    expect(at(15).playing).toBe(true);
    expect(at(17).playing).toBe(false);
  });
});

describe('a video’s picture', () => {
  it('is laid out the same at every quality, on whole pixels', () => {
    for (const layout of ['landscape', 'portrait'] as const)
      for (const quality of ['720p', '1080p', '2160p'] as VideoQuality[]) {
        const size = videoSize({ quality, layout });
        const screen = videoScreen(layout);
        expect(size.width / screen.width).toBeCloseTo(size.height / screen.height, 6);
        // Never drawn smaller than the video.
        expect(highwaySharpness(quality)).toBeGreaterThanOrEqual(1);
      }
  });
});
