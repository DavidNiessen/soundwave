/**
 * Draws the game's HUD for a video worker that asks for it (see HudFilm): a worker has no elements
 * of its own.
 */
import type { HudFilm } from './hudFilm';
import type { FromVideo, HudReel, ToVideo, PaintJob } from './protocol';

export class HudDesk {
  private film: HudFilm | null = null;
  private closed = false;

  constructor(private readonly worker: Worker) {}

  /** Done with the HUD on show; another may be asked for. */
  close() {
    this.film?.dispose();
    this.film = null;
  }

  /** The worker is gone. */
  end() {
    this.closed = true;
    this.close();
  }

  /** Without an answer the worker would wait for good, so any failure is one too. */
  async answer(m: Extract<FromVideo, { type: 'hud-open' | 'hud' }>, job: PaintJob | undefined) {
    let reel: HudReel | null = null;
    try {
      if (m.type === 'hud-open') {
        this.close();
        const { HudFilm } = await import('./hudFilm');
        const film = await HudFilm.open({ ...job!, video: m.video }, m.place);
        if (this.closed) return film.dispose();
        this.film = film;
        reel = { frames: [], sheets: [] };
      } else reel = await this.film!.draw(m.frames, m.unseen);
    } catch (e) {
      if (this.closed) return;
      console.warn('The game’s HUD could not be pictured for the video; a drawn one takes its place', e);
      this.close();
    }
    this.worker.postMessage({ type: 'hud', id: m.id, reel } satisfies ToVideo, reel?.sheets ?? []);
  }
}
