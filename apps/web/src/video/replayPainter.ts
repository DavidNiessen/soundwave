/**
 * Draws a replay as its video shows it, one frame after another on the video's own clock, from any
 * moment of the run: the stage and the highway on canvases of their own, laid onto one canvas with
 * the HUD (see composeVideoFrame). It runs in a worker, for the video itself (replayVideo) and for
 * the picture shown while the video is set up (replayPreview).
 */
import { BufferAnalyser } from '../audio/bufferAnalyser';
import { findBreaks, highwayAway, interludes } from '../game/breaks';
import type { GameSession } from '@soundwave/core/game/GameSession';
import type { HudPlace } from '../game/hudWriter';
import { ReplayPlayback, showdownMarks } from '@soundwave/core/game/replay';
import { highwaySpeed } from '../game/settings';
import { feedbackFor, ShowPulse } from '../game/showPulse';
import { FINALE_SECONDS, REPLAY_START } from '../game/timing';
import { highwaySharpness, videoScreen, videoSize } from '../game/videoExport';
import { Highway, type HighwayLayout } from '../render/Highway';
import { Stage } from '../render/stage/Stage';
import { composeVideoFrame, videoHudFrame } from '../render/videoHud';
import { drawBackdrop, gradientBackdrop, movingBackdrop, pictureBackdrop, type VideoBackdrop } from './backdrop';
import { HudAhead } from './hudAhead';
import type { HudFrame, HudReel, PaintJob } from './protocol';

/** Seconds drawn unseen before a frame from inside the song, so the lights, the highway and the HUD have settled. */
export const WARM_UP = 0.7;

/** Frames of the HUD pictured at once: a picture costs much the same however much is on it. */
const REEL = 20;

/** The game's own HUD, from the page (see hudFilm): null where it cannot be had. */
export interface HudSource {
  open(place: HudPlace, video: PaintJob['video']): Promise<HudReel | null>;
  /** `unseen`: how many of the first frames only move the HUD on, and are not pictured. */
  frames(frames: HudFrame[], unseen: number): Promise<HudReel | null>;
}

const DIFFICULTY_NAME = { easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' } as const;
const PART_NAME = { lead: 'Lead', bass: 'Bass', drums: 'Drums', vocals: 'Vocals' } as const;

export class ReplayPainter {
  /** What `frame` paints on. */
  readonly out = new OffscreenCanvas(16, 16);
  /** Song time of the frame painted last. */
  t = REPLAY_START;
  /** Song time the run ended at, once it has: the finale plays from then. */
  over = Number.POSITIVE_INFINITY;
  readonly songLength: number;

  private readonly g = this.out.getContext('2d', { alpha: false })!;
  private readonly hwCanvas = new OffscreenCanvas(16, 16);
  private readonly highway: Highway;
  private layout!: HighwayLayout;
  private stageCanvas: OffscreenCanvas | null = null;
  private stage: Stage | null = null;
  /** The player's own gradient, picture or video in the stage's place. */
  private own: VideoBackdrop | null = null;
  private readonly ownCanvas = new OffscreenCanvas(16, 16);
  private readonly ownG = this.ownCanvas.getContext('2d', { alpha: false })!;
  private art: ImageBitmap | null = null;

  private playback!: ReplayPlayback;
  private session!: GameSession;
  private show!: ShowPulse;
  private readonly bands: BufferAnalyser;
  private readonly hits;
  private readonly breaks;
  private feedback: { text: string; kind: string; at: number } | null = null;

  /** The video's clock (ms), which only ever runs forward: a jump goes on from where it was. */
  private clock = 0;
  private from = REPLAY_START;
  private i = 0;

  private place!: HudPlace;
  private filmed = false;
  private nextReel: () => Promise<HudReel | null> = () => Promise.resolve(null);
  private coming: Promise<HudReel | null> = Promise.resolve(null);
  private reel: HudReel | null = null;
  private reelAt = 0;

  private constructor(
    private readonly job: PaintJob,
    /** Its HUD and stage may be switched off and on between two frames. */
    public video: PaintJob['video'],
    private readonly hud: HudSource,
  ) {
    const { chart } = job;
    this.g.imageSmoothingQuality = 'high';
    this.songLength = (job.song.channels[0]?.length ?? 0) / job.song.sampleRate;
    this.bands = new BufferAnalyser(job.song);
    // As on screen (PlayController): a Showdown's hits haze the highway, and in a long break the
    // highway leaves, with the deck's dial.
    this.hits = showdownMarks(job.inputs).hits;
    this.breaks = interludes(findBreaks(chart));
    this.measure();
    this.highway = new Highway(this.hwCanvas, chart, () => this.layout);
    this.highway.speed = highwaySpeed(job.trackSpeed);
    this.highway.setLook(job.lanes);
  }

  /** Builds everything; `seek` says where to begin. */
  static async open(job: PaintJob, hud: HudSource): Promise<ReplayPainter> {
    const p = new ReplayPainter(job, job.video, hud);
    try {
      p.highway.resize();
      await p.highway.ready;
      await p.buildBackground();
      // A picture that cannot be read leaves the bar without artwork.
      p.art = job.cover && job.video.hud ? await createImageBitmap(job.cover).catch(() => null) : null;
      await p.openHud();
      return p;
    } catch (e) {
      p.dispose();
      throw e;
    }
  }

  dispose() {
    this.highway.dispose();
    this.stage?.dispose();
    this.own?.dispose();
    this.dropReel();
  }

  private measure() {
    const { width, height } = videoSize(this.video);
    // The highway, laid out as in the game on a screen of the video's shape (`--strike` in styles.css).
    const screen = videoScreen(this.video.layout);
    const dpr = (width / screen.width) * highwaySharpness(this.video.quality);
    this.layout = { ...screen, dpr, deckShare: 0, strike: 0.76, pads: 'pill' };
    for (const c of [this.out, this.hwCanvas, this.ownCanvas]) Object.assign(c, { width, height });
    this.g.imageSmoothingQuality = 'high';
  }

  private async buildBackground() {
    const { job } = this;
    const { width, height } = this.out;
    const backdrop = job.backdrop;
    if (!this.video.stage || backdrop.kind === 'night') return;
    // The 3D stage only where the player's stage is one: their gradient, picture or video is laid
    // down in its place instead.
    try {
      if (backdrop.kind === 'venue') {
        this.stageCanvas = new OffscreenCanvas(width, height);
        this.stage = await Stage.create(this.stageCanvas, job.graphics, {
          mode: 'play',
          part: job.chart.part,
          venue: backdrop.venue,
          look: backdrop.look,
        });
        this.stage.setSize(width, height, 1);
        await this.stage.prepare();
      } else {
        this.own?.dispose();
        this.own = null;
        this.own =
          backdrop.kind === 'gradient'
            ? gradientBackdrop(backdrop.colors, width, height)
            : backdrop.kind === 'image'
              ? await pictureBackdrop(backdrop.file, width, height)
              : await movingBackdrop(backdrop.file, width, height);
      }
    } catch (e) {
      // Without it the video is made over the plain night.
      console.warn('What stands behind the highway could not be built for the video', e);
      this.stage?.dispose();
      this.stage = null;
    }
  }

  private async openHud() {
    const pads = this.highway.padScreenPositions();
    const laneW = pads.length > 1 ? (pads[pads.length - 1].x - pads[0].x) / (pads.length - 1) : 90;
    this.place = { x: (pads[0].x + pads[pads.length - 1].x) / 2, y: pads[0].y, laneW, width: laneW * pads.length };
    this.filmed = this.video.hud && (await this.hud.open(this.place, this.video)) !== null;
  }

  /** Another shape of video: everything is laid out for it. `seek` comes next. */
  async reshape(video: PaintJob['video']) {
    this.video = video;
    this.measure();
    this.highway.resize();
    const { width, height } = this.out;
    if (this.stage) this.stage.setSize(width, height, 1);
    else await this.buildBackground();
    await this.openHud();
  }

  /**
   * Goes to `t`: the next frames are the ones from there on, `unseen` of them to be painted with
   * `show` false. `on`: more are wanted after the first one shown, so their HUD is got ready ahead.
   */
  seek(t: number, unseen: number, on: boolean) {
    const { chart, inputs } = this.job;
    const { fps } = this.video;
    this.clock += ((this.i + 1) * 1000) / fps;
    this.from = t - unseen / fps;
    this.i = 0;
    this.over = Number.POSITIVE_INFINITY;
    this.feedback = null;
    this.playback = new ReplayPlayback(chart, inputs);
    // Played up to here before anything listens: what came before says nothing on screen.
    this.playback.advance(this.from);
    this.session = this.playback.session;
    this.highway.attach(this.session);
    this.highway.reset();
    this.session.on((e) => {
      const fb = feedbackFor(e);
      if (fb) this.feedback = { text: fb.text, kind: fb.kind, at: this.now };
      if (e.type === 'overdrive-start') this.stage?.overdriveStart();
    });
    this.show = new ShowPulse(chart, this.clock);
    this.show.meter.setAnalyser(this.bands as unknown as AnalyserNode);
    this.show.from(this.from);

    this.dropReel();
    // A reel still on its way belongs to where the painter was.
    void this.coming.then((r) => r?.sheets.forEach((s) => s.close()));
    this.nextReel = () => Promise.resolve(null);
    this.coming = Promise.resolve(null);
    if (!this.filmed || !this.video.hud) return;
    const ahead = new HudAhead(chart, inputs, this.songLength, fps, this.from, this.clock);
    this.coming = this.hud.frames(ahead.next(unseen + (on ? REEL : 1)), unseen);
    if (on) this.nextReel = () => this.hud.frames(ahead.next(REEL), 0);
  }

  private get now() {
    return this.clock + (this.i * 1000) / this.video.fps;
  }

  private dropReel() {
    for (const sheet of this.reel?.sheets ?? []) sheet.close();
    this.reel = null;
    this.reelAt = 0;
  }

  /** The next frame, painted on `out` unless `show` is false. */
  async frame(show = true) {
    const { job, video, session, stage } = this;
    const { chart } = job;
    const { width, height } = this.out;
    const t = (this.t = this.from + this.i / video.fps);
    const now = this.now;
    const running = this.over === Number.POSITIVE_INFINITY;
    this.bands.at(t);
    if (running) {
      this.playback.advance(t);
      if (t > chart.duration + 0.5 && t > this.songLength) {
        this.playback.finish();
        stage?.finale(FINALE_SECONDS);
        this.over = t;
      }
    }
    const withStage = video.stage && !!stage;
    const f = this.show.frame(t, now, session.overdriveActive, withStage);
    this.highway.fog = this.hits.some(([a, b]) => t >= a && t < b) ? 1 : 0;
    const away = this.over === Number.POSITIVE_INFINITY ? highwayAway(t, this.breaks) : 0;
    this.highway.away = away;
    // The stage and the highway are drawn, and read, in this one task: their pictures are still in
    // their canvases.
    if (withStage && f.stage) {
      stage.setBands(f.bands);
      stage.render({ beat: f.beat, intensity: f.stage.intensity, overdrive: f.stage.overdrive, barSeconds: f.stage.barSeconds, now });
    }
    this.highway.render(t, session, f.pulse, now);
    this.i++;
    if (!show) {
      this.reelAt++;
      return;
    }
    // Handed over as pictures rather than read from the canvases: reading a WebGL canvas into a 2D
    // one in a worker can copy it through the processor, slowly.
    let background: ImageBitmap | null = withStage ? this.stageCanvas!.transferToImageBitmap() : null;
    if (this.own && video.stage) {
      const { backdrop } = job;
      drawBackdrop(this.ownG, width, height, await this.own.at(t - REPLAY_START), 'dim' in backdrop ? backdrop.dim : 0, f.bands.low);
      background = this.ownCanvas.transferToImageBitmap();
    }
    const highwayPicture = this.hwCanvas.transferToImageBitmap();
    if (this.filmed && video.hud && (!this.reel || this.reelAt >= this.reel.frames.length)) {
      // The first reel starts with the frames nobody sees, which have been counted already.
      const skipped = this.reel ? 0 : this.reelAt;
      this.dropReel();
      this.reel = await this.coming;
      this.reelAt = skipped;
      this.filmed = this.reel !== null;
      this.coming = this.nextReel();
    }
    const scale = width / this.layout.width;
    const { place } = this;
    const hud = !video.hud
      ? null
      : this.filmed && this.reel
        ? this.reel.frames[this.reelAt++]
        : videoHudFrame({
            t,
            now,
            duration: chart.duration,
            title: job.title,
            part: `${PART_NAME[chart.part]}, ${DIFFICULTY_NAME[chart.difficulty]}`,
            art: this.art,
            session,
            feedback: this.feedback,
            deck: away < 0.5 ? { x: place.x * scale, y: place.y * scale, width: place.width * scale } : null,
          });
    composeVideoFrame(this.g, width, height, background, highwayPicture, hud, 1 - away);
    background?.close();
    highwayPicture.close();
  }
}
