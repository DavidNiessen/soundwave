/**
 * The picture shown while a replay's video is set up: a frame of the video as it would come out,
 * from any moment of the run. One asked for while another is painted waits; of several waiting, only
 * the newest is painted, so dragging along the song never falls behind.
 */
import { REPLAY_START } from '../game/timing';
import type { PreviewAsk, PaintJob } from './protocol';
import { ReplayPainter, WARM_UP, type HudSource } from './replayPainter';

export class ReplayPreview {
  private wanted: PreviewAsk | null = null;
  private busy = false;

  private constructor(
    private readonly painter: ReplayPainter,
    private readonly shown: (picture: ImageBitmap, t: number) => void,
    private readonly failed: (e: unknown) => void,
  ) {}

  static async open(job: PaintJob, hud: HudSource, shown: ReplayPreview['shown'], failed: ReplayPreview['failed']) {
    return new ReplayPreview(await ReplayPainter.open(job, hud), shown, failed);
  }

  at(ask: PreviewAsk) {
    this.wanted = ask;
    if (!this.busy) void this.work();
  }

  private async work() {
    this.busy = true;
    try {
      while (this.wanted) {
        const ask = this.wanted;
        this.wanted = null;
        const p = this.painter;
        const video = { ...p.video, hud: ask.hud, stage: ask.stage, layout: ask.layout };
        // Laid out with the HUD whether it is shown or not: it can be switched on at any time.
        if (ask.layout !== p.video.layout) await p.reshape({ ...video, hud: true, stage: true });
        p.video = video;
        const unseen = Math.round(WARM_UP * video.fps);
        p.seek(Math.max(REPLAY_START + WARM_UP, ask.t), unseen, false);
        for (let i = 0; i < unseen; i++) await p.frame(false);
        await p.frame();
        this.shown(p.out.transferToImageBitmap(), ask.t);
        // The next question may be waiting among the worker's messages.
        await new Promise((r) => setTimeout(r, 0));
      }
    } catch (e) {
      this.failed(e);
    } finally {
      this.busy = false;
    }
  }
}
