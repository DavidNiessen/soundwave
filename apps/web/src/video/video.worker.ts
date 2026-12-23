/// <reference lib="webworker" />
/**
 * The worker replay videos are made in (see makeReplayVideo): one job at a time, held between two
 * frames while the page asks it to wait (a song is being played), and dropped when cancelled. A second
 * one paints the picture shown while a video is set up (see ReplayPreview).
 */
import { proxyWorkerFetch } from '../app/workerFetch';
import bold from '@soundwave/brand/fonts/bai-jamjuree/bai-jamjuree-latin-700-normal.woff2?url';
import semibold from '@soundwave/brand/fonts/bai-jamjuree/bai-jamjuree-latin-600-normal.woff2?url';
import type { FromVideo, HudReel, ToVideo } from './protocol';
import type { HudSource } from './replayPainter';
import { ReplayPreview } from './replayPreview';
import { makeReplayVideo, VideoCancelled } from './replayVideo';

const scope = self as unknown as DedicatedWorkerGlobalScope & { fonts?: FontFaceSet };
const post = (m: FromVideo, transfer: Transferable[] = []) => scope.postMessage(m, transfer);
// Where a worker cannot fetch the game's files itself (the macOS app), the page fetches them.
const fetched = proxyWorkerFetch((m, transfer) => scope.postMessage(m, transfer));

/** The HUD's typeface, loaded here as well: a worker does not share the page's fonts. */
let fonts: Promise<unknown> | null = null;
const loadFonts = () =>
  (fonts ??= Promise.all(
    [
      { url: semibold, weight: '600' },
      { url: bold, weight: '700' },
    ].map(async ({ url, weight }) => {
      if (!scope.fonts || typeof FontFace !== 'function') return;
      const face = new FontFace('Bai Jamjuree', `url(${url})`, { weight });
      scope.fonts.add(await face.load());
    }),
  ).catch(() => undefined));

let paused = false;
let wake: (() => void) | null = null;
const cancelled = new Set<string>();
const mayGoOn = () => (paused ? new Promise<void>((resolve) => (wake = resolve)) : Promise.resolve());

/** Takes the page's answer about the HUD: one is asked for at a time. A job dropped meanwhile leaves its own unanswered. */
let hudAsked: { id: string; answer(reel: HudReel | null): void } | null = null;
const askHud = (m: Extract<FromVideo, { type: 'hud-open' | 'hud' }>) =>
  new Promise<HudReel | null>((answer) => {
    hudAsked = { id: m.id, answer };
    post(m);
  });

const hudOf = (id: string): HudSource => ({
  open: (place, video) => askHud({ type: 'hud-open', id, place, video }),
  frames: (frames, unseen) => askHud({ type: 'hud', id, frames, unseen }),
});

/** Takes the page's word that a piece of the file is written: one is sent at a time. */
let writing: ((error?: string) => void) | null = null;
const write = (id: string, at: number, data: Uint8Array) =>
  new Promise<void>((resolve, reject) => {
    writing = (error) => (error === undefined ? resolve() : reject(new Error(error)));
    // A copy, handed over: the MP4 writer goes on using its own.
    const piece = data.slice();
    post({ type: 'write', id, at, data: piece }, [piece.buffer]);
  });

/** How often the video is shown while it is made (ms), and how wide. */
const LOOK_EVERY = 500;
const LOOK_WIDTH = 960;
let watched = false;
let looked = 0;
const look = (id: string, frame: OffscreenCanvas) => {
  if (!watched || performance.now() - looked < LOOK_EVERY) return;
  looked = performance.now();
  const k = Math.min(1, LOOK_WIDTH / Math.max(frame.width, frame.height));
  void createImageBitmap(frame, { resizeWidth: Math.round(frame.width * k), resizeHeight: Math.round(frame.height * k) }).then(
    (picture) => post({ type: 'picture', id, picture }, [picture]),
    () => {},
  );
};

let preview: Promise<ReplayPreview | null> | null = null;

function canMakeVideos(): boolean {
  try {
    if (typeof VideoEncoder !== 'function' || typeof OffscreenCanvas !== 'function') return false;
    return !!new OffscreenCanvas(16, 16).getContext('webgl2');
  } catch {
    return false;
  }
}

scope.onmessage = async (e: MessageEvent<ToVideo>) => {
  if (fetched(e.data)) return;
  const m = e.data;
  switch (m.type) {
    case 'probe':
      return post({ type: 'probe', ok: canMakeVideos() });
    case 'pause':
      paused = true;
      return;
    case 'resume':
      paused = false;
      wake?.();
      wake = null;
      return;
    case 'cancel':
      cancelled.add(m.id);
      // A job waiting for a song to end is dropped now, not when the song ends.
      wake?.();
      wake = null;
      return;
    case 'hud':
      if (hudAsked?.id === m.id) {
        hudAsked.answer(m.reel);
        hudAsked = null;
      } else for (const sheet of m.reel?.sheets ?? []) sheet.close();
      return;
    case 'written':
      writing?.(m.error);
      writing = null;
      return;
    case 'watch':
      watched = m.on;
      return;
    case 'preview-open': {
      const failed = (err: unknown) => {
        console.warn('The video could not be shown before it is made', err);
        post({ type: 'preview-failed' });
      };
      preview = loadFonts()
        .then(() => ReplayPreview.open(m.job, hudOf(m.job.id), (picture, t) => post({ type: 'preview', picture, t }, [picture]), failed))
        .catch((err) => {
          failed(err);
          return null;
        });
      return;
    }
    case 'preview-at':
      return void preview?.then((p) => p?.at(m.ask));
    case 'start': {
      const { job } = m;
      try {
        await loadFonts();
        await makeReplayVideo(job, {
          progress: (done, speed) => post({ type: 'progress', id: job.id, done, speed }),
          mayGoOn: () => (cancelled.has(job.id) ? Promise.resolve() : mayGoOn()),
          cancelled: () => cancelled.has(job.id),
          hud: hudOf(job.id),
          picture: (frame) => look(job.id, frame),
          write: (at, data) => write(job.id, at, data),
        });
        post({ type: 'done', id: job.id });
      } catch (err) {
        if (err instanceof VideoCancelled || cancelled.has(job.id)) post({ type: 'cancelled', id: job.id });
        else post({ type: 'failed', id: job.id, message: err instanceof Error ? err.message : String(err) });
      } finally {
        cancelled.delete(job.id);
      }
    }
  }
};
