import type { Part } from '@soundwave/core/chart/types';
import type { BandLevels } from '../../audio/bands';
import type { GraphicsSettings } from '../../game/graphics';
import type { RingPlace, RingSeat } from '../aurora/ring';
import type { Avatars, StageCast, StageOptions } from './Stage';
import type { StageLook } from './look';

/** What the music is doing, as the page last heard it. The stage reads the latest on each of its frames. */
export interface StageInput {
  /** How busy the music is, 0..1. */
  intensity: number;
  overdrive: boolean;
  /** Seconds per bar, for pacing camera moves. */
  barSeconds: number;
  bands: BandLevels;
}

/**
 * How often a stage draws: every frame, or a frame now and then (the picture stays up while a screen
 * on top has the machine to itself), or not at all (built ahead of the song it is for, see songStage).
 * In a hidden window no stage draws at all (see `visible`).
 */
export type StageRate = 'full' | 'frozen' | 'parked';

export type Beat = 'beat' | 'downbeat';

/** From the page to the stage host. Every message but `preload`, `visible` and `sticker` names one stage. */
export type ToStage =
  | { type: 'detail'; value: import('../players/materials').Detail }
  | { type: 'material'; request: number; file: ArrayBuffer | null }
  | { type: 'preload' }
  | { type: 'visible'; visible: boolean }
  /** A sticker somebody on stage wears, drawn by the page (render/players/stickers.ts). */
  | { type: 'sticker'; id: string; picture: ImageBitmap }
  /** The figure of a server's character the worker asked for (`figure-wanted`), or null when there is none. */
  | { type: 'figure'; id: string; part: Part; file: ArrayBuffer | null }
  | {
      type: 'create';
      id: number;
      canvas: HTMLCanvasElement | OffscreenCanvas;
      graphics: GraphicsSettings;
      options: StageOptions;
      width: number;
      height: number;
      dpr: number;
    }
  | { type: 'size'; id: number; width: number; height: number; dpr: number }
  | { type: 'input'; id: number; input: StageInput }
  | { type: 'beat'; id: number; beat: Beat }
  | { type: 'rate'; id: number; rate: StageRate }
  /** How the player's stage looks (it can change while the stage runs). */
  | { type: 'look'; id: number; look: StageLook }
  /** The newest frame of the player's video on the stage's screens (null: their own pictures again). */
  | { type: 'screen'; id: number; frame: ImageBitmap | null }
  | { type: 'overdrive'; id: number }
  /** A drop tried out in the stage browser: the pyro fires, and the jets keep time for `seconds`. */
  | { type: 'drop'; id: number; seconds: number }
  | { type: 'finale'; id: number; seconds: number }
  /** Makes a stage used before ready for another song: who is played, how they look, and a clean show. */
  | { type: 'recast'; id: number; cast: StageCast }
  /** The highway's frames come late: how far the stage steps back for it, 0 (not at all) to 3. */
  | { type: 'relief'; id: number; level: number }
  /** Dresses the band as the players on its parts, and those on a Showdown's ring (`seats`) as they look now. */
  | { type: 'avatars'; id: number; avatars: Avatars; seats?: RingSeat[] }
  /** A Showdown's players on a ring of podiums in place of the band, or the band again (null). */
  | { type: 'ring'; id: number; seats: RingSeat[] | null }
  /** A Showdown's board as it stands: the ring's podiums follow it. */
  | { type: 'places'; id: number; places: RingPlace[] }
  /** A Showdown Strike flies from one player to another and lands in `ms` milliseconds. */
  | { type: 'strike'; id: number; from: string; to: string; ms: number }
  | { type: 'debug'; id: number }
  /** Sends a copy of every frame drawn (`frame`) while on: for recording a video. */
  | { type: 'capture'; id: number; on: boolean }
  /**
   * Draws one frame of a video now, on the video's clock (`now`, ms), and sends it back (`frame`
   * with the same `seq`). From the first step on the stage draws only when asked.
   */
  | { type: 'step'; id: number; seq: number; now: number; input: StageInput; beat: Beat | 'none' }
  | { type: 'dispose'; id: number };

/** From the stage host to the page. */
export type FromStage =
  | { type: 'material-wanted'; request: number; id: string; part: Part; hash: string }
  /** Asks the page for a server's character: only the page is signed in, and keeps what came. */
  | { type: 'figure-wanted'; id: string; part: Part }
  /** The GPU's name, for the Auto graphics tier (null when the browser does not tell). */
  | { type: 'gpu'; name: string | null }
  /** How much of the venue has arrived, 0..1. */
  | { type: 'venue'; share: number }
  /** The first frame is on screen. */
  | { type: 'shown'; id: number }
  /** The stage could not be built (no WebGL on this canvas, say). */
  | { type: 'failed'; id: number; message: string; webgl: boolean }
  | { type: 'debug'; id: number; info: Record<string, unknown> }
  /** A frame just drawn, while capture is on, or the one a `step` asked for (its `seq`). */
  | { type: 'frame'; id: number; frame: ImageBitmap; seq?: number }
  /** A `step` could not give a frame (the stage is not built). */
  | { type: 'no-frame'; id: number; seq: number };
