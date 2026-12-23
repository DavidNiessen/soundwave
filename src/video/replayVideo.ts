/**
 * A replay's video, or a clip of it, made from start to end without a page: in a worker of its own,
 * so the game stays free while it is made. Each frame is painted on the video's clock (see
 * ReplayPainter) and encoded with the song beside it (see videoRender), and the file is written
 * where the player chose while it is made.
 */
import { REPLAY_START } from '../game/timing';
import { startFrameEncoder, type VideoSound } from '../game/videoRender';
import type { VideoJob } from './protocol';
import { ReplayPainter, WARM_UP, type HudSource } from './replayPainter';

/** Seconds of the finale after the last note. */
export const VIDEO_TAIL = 3;

/** How a clip's sound comes in and goes out, seconds: a cut in the middle of the music would crack. */
const FADE_IN = 0.15;
const FADE_OUT = 0.5;

export class VideoCancelled extends Error {}

export interface VideoHooks {
  /** Called now and then: the share made (0..1), and seconds of video per second of work. */
  progress(done: number, speed: number | null): void;
  /** Called with every frame as it is made, for whoever would like to look. */
  picture(frame: OffscreenCanvas): void;
  /** Resolves once the job may go on (it waits while a song is played). */
  mayGoOn(): Promise<void>;
  cancelled(): boolean;
  hud: HudSource;
  /** Writes a piece of the file at its place. */
  write(at: number, data: Uint8Array): Promise<void>;
}

/** What goes into the encoder of a video, or a clip, for its sound. */
function soundOf(job: VideoJob): VideoSound | null {
  if (!job.music) return null;
  const { clip } = job;
  if (!clip) return { ...job.song, leadIn: -REPLAY_START };
  return { ...job.song, leadIn: -clip.from, end: clip.to - clip.from, fadeIn: FADE_IN, fadeOut: FADE_OUT };
}

export async function makeReplayVideo(job: VideoJob, hooks: VideoHooks): Promise<void> {
  const { chart, video, clip } = job;
  const { fps } = video;
  const painter = await ReplayPainter.open(job, hooks.hud);
  try {
    if (hooks.cancelled()) throw new VideoCancelled();
    const from = clip?.from ?? REPLAY_START;
    const unseen = clip ? Math.round(WARM_UP * fps) : 0;
    const total = clip
      ? Math.max(1, Math.round((clip.to - clip.from) * fps))
      : Math.ceil((Math.max(chart.duration, painter.songLength) + 0.5 + VIDEO_TAIL - REPLAY_START) * fps);
    painter.seek(from, unseen, true);
    for (let i = 0; i < unseen; i++) await painter.frame(false);

    const encoder = await startFrameEncoder(painter.out, job.plan, video, soundOf(job), hooks.write);
    const began = performance.now();
    let waited = 0;
    try {
      for (let i = 0; i < total; i++) {
        // Waiting (while a song is played) is not counted as work.
        const waitFrom = performance.now();
        await hooks.mayGoOn();
        waited += performance.now() - waitFrom;
        if (hooks.cancelled()) throw new VideoCancelled();
        await painter.frame();
        hooks.picture(painter.out);
        await encoder.frame(i);
        // The encoder's promises can keep this loop going without ever giving the worker's messages
        // a turn: it lets them in now and then, so a pause or a cancel is heard at once.
        if (i % 4 === 0) await new Promise((r) => setTimeout(r, 0));
        if (i % 10 === 0) {
          const spent = (performance.now() - began - waited) / 1000;
          hooks.progress(i / total, spent > 0.5 ? (i + 1) / fps / spent : null);
        }
        if (!clip && painter.t - painter.over >= VIDEO_TAIL) break;
      }
      await encoder.finish();
    } catch (e) {
      await encoder.cancel().catch(() => {});
      throw e;
    }
    hooks.progress(1, null);
  } finally {
    painter.dispose();
  }
}
