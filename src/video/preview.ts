/**
 * The picture of a replay's video while it is being set up: a video worker of its own paints it (see
 * ReplayPreview), with the real stage, highway and HUD, so what is shown is what comes out.
 */
import { serveWorkerFetch } from '../app/workerFetch';
import { HudDesk } from './hudDesk';
import type { FromVideo, PaintJob, PreviewAsk, ToVideo } from './protocol';

export class VideoPreview {
  private readonly worker: Worker;
  private readonly desk: HudDesk;

  /** `shown` closes each picture; `failed` is called when there will be none. */
  constructor(job: PaintJob, shown: (picture: ImageBitmap, t: number) => void, failed: () => void) {
    const worker = new Worker(new URL('./video.worker.ts', import.meta.url), { type: 'module', name: 'video preview' });
    this.worker = worker;
    this.desk = new HudDesk(worker);
    worker.onmessage = (e: MessageEvent<FromVideo>) => {
      const m = e.data;
      if (serveWorkerFetch(worker, m)) return;
      if (m.type === 'hud-open' || m.type === 'hud') void this.desk.answer(m, job);
      else if (m.type === 'preview') shown(m.picture, m.t);
      else if (m.type === 'preview-failed') failed();
    };
    worker.onerror = failed;
    worker.postMessage({ type: 'preview-open', job } satisfies ToVideo);
  }

  at(ask: PreviewAsk) {
    this.worker.postMessage({ type: 'preview-at', ask } satisfies ToVideo);
  }

  close() {
    this.desk.end();
    this.worker.terminate();
  }
}
