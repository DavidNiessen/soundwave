import type { Chart } from '@soundwave/core/chart/types';
import type { GraphicsSettings } from '../game/graphics';
import type { LaneLook } from '../render/tilePalette';
import type { StageLook } from '../render/stage/look';
import type { VenueId } from '../render/venues/catalog';
import type { HudPlace, HudRun } from '../game/hudWriter';
import type { Beat } from '../game/showPulse';
import type { ReplayInputs } from '@soundwave/core/game/replay';
import type { VideoClip, VideoExportSettings, VideoLayout } from '../game/videoExport';
import type { SongSamples, VideoPlan } from '../game/videoRender';

/** Everything a worker needs to draw a replay as its video, with nothing of the page. */
export interface PaintJob {
  id: string;
  title: string;
  /** The song's artwork, for the HUD. */
  cover?: Blob;
  chart: Chart;
  inputs: ReplayInputs;
  /** The song's samples (copies, handed over to the worker). */
  song: SongSamples;
  trackSpeed: number;
  /** The lanes' colours and shapes, as the player has them. */
  lanes: LaneLook;
  /** The stage's graphics. */
  graphics: GraphicsSettings;
  /** The player's size of the interface, for the HUD. */
  uiScale: number;
  /**
   * What stands behind the highway: the player's stage (its venue, picked already when it is
   * Random, and its look), or a gradient, picture or video of their own, or the plain night.
   */
  backdrop:
    | { kind: 'venue'; venue: VenueId; look: StageLook }
    /** `dim`: how much it is darkened, as behind the highway in the game. */
    | { kind: 'gradient'; colors: [string, string]; dim: number }
    /** The player's picture or video file (a Blob is handed to the worker without being copied). */
    | { kind: 'image' | 'video'; file: Blob; dim: number }
    | { kind: 'night' };
  video: VideoExportSettings;
}

/** Everything a worker needs to make a replay's video. */
export interface VideoJob extends PaintJob {
  /** Whether the video has the song in it. */
  music: boolean;
  /** Only this stretch of the replay (none: all of it, with its lead-in and the finale). */
  clip?: VideoClip;
  plan: Extract<VideoPlan, { kind: 'frames' }>;
}

/** What the HUD shows in one frame, for the page to draw (see hudFilm). */
export interface HudFrame {
  /** The first of a run of frames: the HUD is put where the run stands, wherever it was. */
  first: boolean;
  /** Song time (seconds), and the video's clock (ms), which the HUD's animations run on. */
  t: number;
  now: number;
  beat: Beat;
  run: HudRun;
  /** The song is not over: a break shows its countdown. */
  playing: boolean;
  /** How a note went in this frame. */
  feedback: { text: string; kind: string; delta?: number } | null;
  /** The highway is gone for an interlude. */
  interlude: boolean;
  /** A Showdown hit holds the multiplier down. */
  drained: boolean;
}

/** A part of the HUD in a frame: where it goes on the video, and where its picture lies on the sheet. */
export interface HudPiece {
  x: number;
  y: number;
  width: number;
  height: number;
  sheet: ImageBitmap;
  sx: number;
  sy: number;
}

/** The HUD of several frames: the pieces of each one, their pictures together on a few sheets. */
export interface HudReel {
  frames: HudPiece[][];
  sheets: ImageBitmap[];
}

/** Which picture of the video to show while it is set up. */
export interface PreviewAsk {
  /** Song time. */
  t: number;
  layout: VideoLayout;
  hud: boolean;
  stage: boolean;
}

/** From the page to the video worker. */
export type ToVideo =
  /** Asks whether the worker can make videos: draw with WebGL and encode with WebCodecs. */
  | { type: 'probe' }
  | { type: 'start'; job: VideoJob }
  /** Holds the job between two frames until `resume` (a song is being played). */
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'cancel'; id: string }
  /** Whether anyone looks at the video as it is made: its frames are then sent now and then. */
  | { type: 'watch'; on: boolean }
  /** The answer to a `write`: the piece is in the file, or why it is not. */
  | { type: 'written'; id: string; error?: string }
  /** Sets up the picture of a video shown before it is made and asks for one. */
  | { type: 'preview-open'; job: PaintJob }
  | { type: 'preview-at'; ask: PreviewAsk }
  /** The answer to `hud-open` (an empty reel) and to each `hud`, or null where the page cannot draw the HUD. */
  | { type: 'hud'; id: string; reel: HudReel | null };

/** From the video worker to the page. */
export type FromVideo =
  | { type: 'probe'; ok: boolean }
  /** `done`: the share of the video made, 0..1; `speed`: seconds of video made per second. */
  | { type: 'progress'; id: string; done: number; speed: number | null }
  /** Asks the page to set the game's own HUD up for the job, with the highway where it stands. */
  | { type: 'hud-open'; id: string; place: HudPlace; video: VideoExportSettings }
  /** `unseen`: how many of the first frames only move the HUD on. */
  | { type: 'hud'; id: string; frames: HudFrame[]; unseen: number }
  /** A piece of the file, and where it goes. The next one waits for `written`. */
  | { type: 'write'; id: string; at: number; data: Uint8Array<ArrayBuffer> }
  /** The video as it is being made, small. */
  | { type: 'picture'; id: string; picture: ImageBitmap }
  | { type: 'preview'; picture: ImageBitmap; t: number }
  | { type: 'preview-failed' }
  /** Everything is written: the file can be closed. */
  | { type: 'done'; id: string }
  | { type: 'failed'; id: string; message: string }
  | { type: 'cancelled'; id: string };
