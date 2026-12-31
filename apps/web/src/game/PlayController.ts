import type { Chart } from '@soundwave/core/chart/types';
import { AudioEngine } from '../audio/AudioEngine';
import { Highway } from '../render/Highway';
import type { StageView } from '../render/stage/StageView';
import { keepSongStage, songStageWaits, takeSongStage } from '../render/stage/songStage';
import type { Avatars } from '../render/stage/Stage';
import type { RingPlace, RingSeat } from '../render/aurora/ring';
import { FramePace } from './framePace';
import { mistakeAt, RESUME_GRACE } from './noMiss';
import { SpeedUp } from './speedUp';
import { resolveGraphics, type GraphicsSettings } from './graphics';
import { GameSession, PHRASE_REWARD, type Results } from '@soundwave/core/game/GameSession';
import {
  ReplayPlayback,
  ReplayRecorder,
  replayResults,
  showdownMarks,
  type ReplayInputs,
  type ShowdownMarks,
} from '@soundwave/core/game/replay';
import { feedbackFor, ShowPulse, type Beat } from './showPulse';
import { FINALE_SECONDS, REPLAY_START } from './timing';
import { BufferAnalyser } from '../audio/bufferAnalyser';
import { LightShow } from '../input/lightbar';
import { Rumbler } from '../input/rumble';
import { findBreaks, highwayAway, interludes, type Break } from './breaks';
import { HudWriter, reducedMotion, type HudRefs } from './hudWriter';
import { GamepadInput, KeyboardInput, TouchInput, type InputHandlers } from './input';
import { MAX_MULTIPLIER, multiplierFor } from '@soundwave/core/game/scoring';
import { highwaySpeed, laneLook, type Settings } from './settings';
import { DRAIN_RULE } from '@soundwave/core/net/protocol';
import { stageVenue } from './stages';
import type { VenueId } from '../render/venues/catalog';

/** Something playing together does to a run for a while (see PlayController.effects). */
interface Effect {
  from: number;
  to: number;
  kind: 'drain' | 'fog';
  state: 0 | 1 | 2;
}

/** `out`: a No Miss run ended by a miss; the song stands where it happened. */
export type PlayPhase = 'countdown' | 'playing' | 'paused' | 'finished' | 'out';

/** A video frame on its way: what it was begun with, and the stage's picture of it, coming. */
export interface FrameJob {
  t: number;
  now: number;
  beat: 'none' | 'beat' | 'downbeat';
  pulse: number;
  picture: Promise<ImageBitmap | null>;
}

const LEAD_IN = 3;
/** The count before a No Miss run that starts over: the player is still in the song. */
export const AGAIN_LEAD_IN = 2;
/** How long the music takes to run down after the miss that ends a No Miss run, s. */
const WIND_DOWN = 0.7;
export { FINALE_SECONDS, REPLAY_START };

/**
 * Drives one play-through: audio, input, session and both renderers. Lives outside React
 * so the frame loop never triggers re-renders; React only sees phase changes and results.
 *
 * Played, every call into the session goes through a recorder, so the run can be saved as a
 * replay. Given a recorded run instead, it plays that back: no input is taken, the session follows
 * the recording, and the song can be paused, sped up, slowed down and jumped through (`seek`).
 */
export class PlayController {
  /** The run's state. A replay that jumps gets a new one (see `seek`). */
  session: GameSession;
  /** Writes down every call into the session while a song is played (absent in a replay). */
  private readonly recorder: ReplayRecorder | null = null;
  /** The recorded run being played back (absent while a song is played). */
  private readonly playback: ReplayPlayback | null = null;
  /** Playback speed: as set in a replay, or as far as a Speed Up run has come. */
  private rate = 1;
  private unwire: () => void = () => {};
  /** Song time from the audio graph rather than the speakers (see AudioEngine.graphTime): a video is recorded. */
  private readonly graphClock: boolean;
  /** Takes the stage's frames while a video is recorded (see `captureStage`). */
  private stageTaker: ((frame: ImageBitmap) => void) | null = null;
  /** How the last note went, for a HUD drawn elsewhere (a video's): the word, its kind and when (performance.now ms). */
  lastFeedback: { text: string; kind: string; at: number } | null = null;
  /** Resolves once the highway can draw and the stage (when there is one) has drawn, or could not be built. */
  readonly ready: Promise<void>;
  private stageSettled: () => void = () => {};
  /** The clock of the frame being made (performance.now ms, or a video's own while it is made frame by frame). */
  private clock = performance.now();
  /** Frames are made one by one for a video (see `beginFrames`): the frame loop does not run. */
  private frames = false;
  /** Called after every frame is drawn, with its song time: a video takes the highway's picture then. */
  onFrame: ((t: number) => void) | null = null;
  private readonly highway: Highway;
  /** Watches the highway's own frames, and has the stage step back when they come late. */
  private readonly pace = new FramePace();
  /** Writes the run onto the HUD's elements. */
  private readonly hudWriter: HudWriter;
  /** How loud the song is in the bass, middle and treble: for the highway's glow and the stage. */
  private readonly show: ShowPulse;
  /**
   * The 3D stage, drawn in a worker of its own (see StageView): the highway and the input never wait
   * for it. The highway stands before the plain night until it is built.
   */
  private stage: StageView | null = null;
  /** The stage on screen; while a rebuilt one (new graphics settings) is still being built, the old one. */
  private shownStage: StageView | null = null;
  private stageHost: HTMLElement | null = null;
  /** The graphics the newest stage was built with, as JSON. */
  private graphicsKey = '';
  /** The venue of the stage in use. */
  private venue: VenueId;
  private readonly input: KeyboardInput | null = null;
  private readonly padInput: GamepadInput | null = null;
  private readonly touchInput: TouchInput | null = null;
  private readonly observer: ResizeObserver;
  private readonly rumble: Rumbler;
  /** The PlayStation controller's light bar; none while a replay is watched. */
  private readonly light: LightShow | null;
  private raf = 0;
  private phase: PlayPhase = 'countdown';
  /** The long breaks, during which the highway leaves the screen (see breaks.highwayAway). */
  private readonly interludes: Break[];
  /** How far the highway is gone now (0..1), for a video to lay it with the same alpha. */
  away = 0;
  private disposed = false;
  private lastCount = -1;
  /** Song time the run starts at (0 unless a chart is test-played from the middle of the song). */
  private startAt = 0;
  /** Overdrive meter when overdrive was activated, for the progressive rumble. */
  private odMeterAtStart = 1;

  /** Keeps the song paused whatever is pressed (while the settings are open over the pause menu). */
  holdPause = false;
  /**
   * A party's song is played live with everyone, so it never stops: pausing only opens the menu
   * over it (`menuOpen`), while the music, the notes and the hits carry on underneath.
   */
  private live = false;
  private menu = false;
  /** The menu over a live song opened or closed (a live song's phase never becomes paused). */
  onMenu: (open: boolean) => void = () => {};
  private isFrozen = false;
  private frozenFrame = 0;

  /**
   * All but stops drawing the stage and the highway while the song is paused (the settings are open
   * over it): the picture stays on screen and the screen on top gets the machine to itself. A frame
   * is still drawn now and then, so a resized window is not left blank.
   */
  get frozen() {
    return this.isFrozen;
  }
  set frozen(on: boolean) {
    if (on === this.isFrozen) return;
    this.isFrozen = on;
    this.stage?.setRate(on ? 'frozen' : 'full');
    if (this.shownStage !== this.stage) this.shownStage?.setRate(on ? 'frozen' : 'full');
  }

  /** Seconds until the song is over, at the speed it plays (the lead-in counted). */
  get songLeft() {
    return Math.max(0, this.chart.duration - this.engine.time()) / this.engine.playbackRate;
  }

  /** Song time now, seconds (negative before the song starts). */
  get time() {
    return this.now();
  }

  private now() {
    return this.graphClock ? this.engine.graphTime() : this.engine.time();
  }

  /** How long the song is, seconds. */
  get duration() {
    return Math.max(this.chart.duration, this.engine.duration, this.playback?.end ?? 0);
  }

  get playbackRate() {
    return this.rate;
  }

  get currentPhase() {
    return this.phase;
  }

  /** The menu is open over a live (party) song. */
  get menuOpen() {
    return this.menu;
  }

  onPhase: (p: PlayPhase, countdown?: number) => void = () => {};
  /** The song is over: how it went, and the run as recorded (absent in a replay). */
  onFinish: (r: Results, inputs?: ReplayInputs) => void = () => {};
  /**
   * Showdown: asked when the overdrive button is pressed with charge to spend. True: the press is a
   * Strike, sent off to be aimed (`spendCharge` or `overdriveNow` follows the answer). False: it is
   * an overdrive, as in any song.
   */
  strike: ((charge: number) => boolean) | null = null;
  private avatars: Avatars | undefined;
  /** A Showdown's players on the stage's ring, and the board's places as last heard. */
  private ring: RingSeat[] | undefined;
  private places: RingPlace[] | null = null;
  /**
   * What playing together does to this run for a while, in song time: Showdown's Drain caps the
   * multiplier and its Fog hazes the far highway.
   * `state`: 0 before it starts, 1 while it lasts, 2 once over.
   */
  private effects: Effect[] = [];
  /** The first miss ends the run (see game/noMiss). */
  private readonly noMiss: boolean;
  /** The song gets faster after every stretch without a mistake (see game/speedUp); null in other runs. */
  private readonly speedUp: SpeedUp | null;
  /** A Speed Up run got faster: the speed it plays at now. */
  onSpeed: ((rate: number) => void) | null = null;
  /** Song time of the miss that ends this run, once there was one. */
  private outAt: number | null = null;
  /** Presses without a note up to this song time are let off (the stretch a resume plays again). */
  private forgiven = -Infinity;
  /** A No Miss run is over: how far through the song it came, 0..1. */
  onOut: ((at: number) => void) | null = null;
  /** The multiplier rule last recorded (GameSession's RULE). */
  private ruleNow = 0;

  constructor(
    private readonly engine: AudioEngine,
    private readonly buffer: AudioBuffer,
    private readonly chart: Chart,
    settings: Settings,
    highwayCanvas: HTMLCanvasElement,
    private readonly hud: HudRefs,
    stageHost?: HTMLElement,
    /** A recorded run to play back instead of taking input. */
    replay?: ReplayInputs,
    /**
     * `graphClock`: follow the audio graph's clock instead of what the speakers play (recording a
     * video). `avatars`: the players' looks for the band on stage. `ring`: a Showdown's players,
     * on a ring of podiums in place of the band. `noMiss`: the first miss ends the run. `speedUp`:
     * the song gets faster the longer it is played without a mistake.
     */
    options: { graphClock?: boolean; avatars?: Avatars; ring?: RingSeat[]; noMiss?: boolean; speedUp?: boolean } = {},
  ) {
    this.noMiss = !!options.noMiss;
    this.speedUp = options.speedUp ? new SpeedUp(chart) : null;
    this.graphClock = !!options.graphClock;
    this.avatars = options.avatars;
    this.ring = options.ring;
    engine.load(buffer);
    engine.offset = settings.offsetMs / 1000;
    engine.volume = settings.volume;
    engine.onEnded = () => this.finish();

    this.show = new ShowPulse(chart);
    this.hudWriter = new HudWriter(hud, chart, this.show.barTimes);
    if (replay) {
      this.playback = new ReplayPlayback(chart, replay);
      this.session = this.playback.session;
      this.marks = showdownMarks(replay);
    } else {
      this.session = new GameSession(chart);
      this.recorder = new ReplayRecorder(this.session);
    }
    // In development the running game can be reached from the console (to start overdrive, say).
    if (import.meta.env.DEV) (window as unknown as { __play?: PlayController }).__play = this;
    this.highway = new Highway(highwayCanvas, chart);
    this.highway.speed = highwaySpeed(settings.trackSpeed);
    this.highway.setLook(laneLook(settings));
    this.interludes = interludes(findBreaks(chart));
    this.show.meter.setAnalyser(engine.analyser);
    this.graphicsKey = JSON.stringify(resolveGraphics(settings.graphics));
    const stageDrawn = stageHost ? new Promise<void>((resolve) => (this.stageSettled = resolve)) : Promise.resolve();
    this.ready = this.highway.ready.then(() => stageDrawn);
    this.venue = stageVenue(settings.stage);
    if (stageHost) {
      // Built once the highway is ready to draw: both compile their shaders in the same GPU process,
      // and the highway, which the player needs first, should not queue behind the stage's.
      // One that waits from before the song has nothing left to compile: it is there at once.
      const build = () => {
        if (this.disposed) return;
        this.stageHost = stageHost;
        this.buildStage();
      };
      if (songStageWaits(JSON.parse(this.graphicsKey), this.venue)) build();
      else void this.highway.ready.then(build);
    }

    const padBindings = chart.lanes === 5 ? settings.pad5 : settings.pad4;
    // A replay is watched, not played: the controller stays still.
    this.rumble = new Rumbler(this.rumbleSettings(settings), chart.lanes, padBindings);
    this.light = this.playback ? null : new LightShow(settings);
    this.wire();

    // The canvas changes size with the window and when the touch pads take the bottom of the screen.
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(highwayCanvas);
    // The text size can be changed over a paused song, and the deck's card with it.
    this.observer.observe(hud.dial.parentElement!);
    window.addEventListener('resize', this.resize);
    this.placeKeys();
    if (this.playback) return;

    const recorder = this.recorder!;
    const keys = chart.lanes === 5 ? settings.keys5 : settings.keys4;
    const handlers: InputHandlers = {
      press: (lane, ts) => {
        // The light flashes for every press, a note there or not, from the countdown on (not under
        // the menu a party song's pause opens over the live song).
        if ((this.phase === 'playing' || this.phase === 'countdown') && !this.menu) {
          this.light?.press(lane, this.clock);
        }
        if (this.phase !== 'playing' || this.menu) return;
        recorder.press(lane, this.engine.time(ts));
      },
      release: (lane, ts) => {
        if (this.phase !== 'playing') return;
        recorder.release(lane, this.engine.time(ts));
      },
      overdrive: () => this.pressOverdrive(),
      pause: () => {
        // With the settings open over the pause menu, Esc and the pause button belong to them.
        if (this.holdPause) return;
        void (this.phase === 'paused' || this.menu ? this.resume() : this.pause());
      },
    };
    this.input = new KeyboardInput(keys, settings.overdriveKey, handlers);
    // Controllers drive the menus while paused, so only take their input during play.
    this.padInput = new GamepadInput(
      padBindings,
      settings.padOverdrive,
      handlers,
      () => (this.phase === 'playing' || this.phase === 'countdown') && !this.menu,
    );

    // Touch: a finger anywhere in a lane's column plays that lane (the highway lights the lane).
    const vibrate = settings.touchHaptics && typeof navigator.vibrate === 'function';
    this.touchInput = new TouchInput(
      hud.touchLayer,
      (x, y) => this.highway.laneAt(x, y),
      handlers,
      (_lane, down) => {
        if (down && vibrate && this.phase === 'playing') navigator.vibrate(8);
      },
    );
    hud.overdriveButton.addEventListener('pointerdown', this.overdrivePress);
  }

  private rumbleSettings(s: Settings): Settings {
    return this.playback ? { ...s, rumble: 'off' } : s;
  }

  /** Listens to the session for the feedback tag, the rumble, the stage and the highway. */
  private wire() {
    this.unwire();
    const chart = this.chart;
    this.highway.attach(this.session);
    this.unwire = this.session.on((e) => {
      if (this.noMiss || this.speedUp) {
        const { counts, time } = this.session;
        const at = mistakeAt(e, chart, time, counts.perfect + counts.great + counts.good > 0, this.forgiven);
        if (at !== null) this.speedUp?.mistake(at);
        if (this.noMiss) this.outAt ??= at;
      }
      const fb = feedbackFor(e);
      if (fb) {
        this.lastFeedback = { text: fb.text, kind: fb.kind, at: this.clock };
        this.hudWriter.feedback(fb.text, fb.kind, fb.delta);
      }
      if (e.type === 'hit') {
        this.rumble.hit(e.lane, e.grade);
        if (chart.notes[e.noteIndex].dur > 0) this.rumble.sustainStart(e.lane);
      } else if (e.type === 'miss') {
        this.rumble.miss(e.lane);
      } else if (e.type === 'release') {
        this.rumble.hit(e.lane, e.grade);
      } else if (e.type === 'release-miss') {
        this.rumble.miss(e.lane);
      } else if (e.type === 'sustain-end') this.rumble.sustainEnd(e.lane);
      else if (e.type === 'overdrive-start') {
        this.stage?.overdriveStart();
        this.odMeterAtStart = Math.max(this.session.overdrive, 0.01);
        this.rumble.overdrive();
      } else if (e.type === 'overdrive-end') this.rumble.overdriveEnd();
      else if (e.type === 'phrase-complete') this.rumble.phraseComplete();
    });
  }

  private readonly resize = () => {
    this.highway.resize();
    this.placeKeys();
  };

  private readonly overdrivePress = (e: Event) => {
    e.preventDefault();
    this.pressOverdrive();
  };

  /** The overdrive button: overdrive, and in a Showdown a Strike too when there is someone to strike. */
  private pressOverdrive() {
    if (this.phase !== 'playing' || !this.recorder || this.menu) return;
    const s = this.session;
    if (this.strike && !s.overdriveActive && s.overdrive >= PHRASE_REWARD && this.strike(s.overdrive)) return;
    this.recorder.overdrive(this.engine.time());
  }

  /**
   * Showdown: the Strike found its target. The charge goes into overdrive as any press's would, so a
   * Strike boosts the striker too; the Strike is marked on the run after it (a no-op for the score
   * once overdrive is on, kept for the replay's marks).
   */
  spendCharge() {
    if (this.phase !== 'playing' || !this.recorder) return;
    const t = this.engine.time();
    this.recorder.overdrive(t);
    this.recorder.strike(t);
  }

  /** Showdown: nobody could be struck, so the press was an overdrive after all. */
  overdriveNow() {
    if (this.phase === 'playing') this.recorder?.overdrive(this.engine.time());
  }

  /**
   * Showdown: a hit on this player from `at` (performance.now ms) for `ms`. Every hit is both: Fog
   * hazes the far highway and Drain halves the streak's multiplier, for as long as it lasts.
   */
  hit(at: number, ms: number) {
    this.addEffect(at, ms, 'fog');
    this.addEffect(at, ms, 'drain');
  }

  /** Showdown: the board as it stands, for the stage's ring (sent on only when it changed). */
  setPlaces(places: RingPlace[]) {
    if (!this.ring || JSON.stringify(places) === JSON.stringify(this.places)) return;
    this.places = places;
    this.stage?.setPlaces(places);
    if (this.shownStage !== this.stage) this.shownStage?.setPlaces(places);
  }

  /**
   * The players look different from now on: a server's character was removed or switched off, or
   * someone left. A Showdown's players keep their podiums, whoever is no longer among `ring` too.
   */
  setLooks(avatars: Avatars | undefined, ring: RingSeat[] | undefined) {
    if (JSON.stringify([avatars, ring]) === JSON.stringify([this.avatars, this.ring])) return;
    this.avatars = avatars;
    this.ring = this.ring?.map((s) => ({ ...s, avatar: (ring?.find((x) => x.id === s.id) ?? s).avatar }));
    for (const stage of new Set([this.stage, this.shownStage])) stage?.setAvatars(avatars ?? {}, this.ring);
  }

  /** Showdown: a Strike between two players, drawn on the stage's ring; it lands at `at` (performance.now ms). */
  showStrike(from: string, to: string, at: number) {
    const ms = Math.max(0, at - performance.now());
    this.stage?.strike(from, to, ms);
    if (this.shownStage !== this.stage) this.shownStage?.strike(from, to, ms);
  }

  private addEffect(at: number, ms: number, kind: 'drain' | 'fog') {
    if (this.playback) return;
    const from = this.engine.time(at);
    this.effects.push({ from, to: from + (ms / 1000) * this.engine.playbackRate, kind, state: 0 });
  }

  /**
   * Starts and ends the effects that fall due by song time t, each at its own time and in order, so
   * the run records the multiplier's rule as it changed.
   */
  private applyEffects(t: number) {
    const due: { at: number; e: Effect; next: 1 | 2 }[] = [];
    for (const e of this.effects) {
      if (e.state === 0 && t >= e.from) due.push({ at: e.from, e, next: 1 });
      if (e.state !== 2 && t >= e.to) due.push({ at: e.to, e, next: 2 });
    }
    due.sort((a, b) => a.at - b.at);
    for (const d of due) {
      d.e.state = d.next;
      this.recordRule(d.at);
    }
    this.effects = this.effects.filter((e) => e.state !== 2);
    this.highway.fog = this.effects.some((e) => e.state === 1 && e.kind === 'fog') ? 1 : 0;
    // The dial shows a Drain holding the multiplier down (see .hud.drained).
    this.hudWriter.drained(this.ruleNow !== 0);
  }

  /** Records the multiplier's rule at song time `at`, if it changed. */
  private recordRule(at: number) {
    const on = (kind: string) => this.effects.some((e) => e.state === 1 && e.kind === kind);
    const rule = on('drain') ? DRAIN_RULE : 0;
    if (rule === this.ruleNow) return;
    this.ruleNow = rule;
    this.recorder?.rule(rule, at);
  }

  /** A replayed Showdown: the player's Strikes and the hits on them, found in the run (see showdownMarks). */
  private marks: ShowdownMarks = { strikes: [], hits: [] };
  /** Song time the replay's Showdown marks were last looked at, to tell which were passed since. */
  private markAt = -Infinity;
  /** A replay passed a Strike the player made, or the start of a hit on them. */
  onReplayMark: ((kind: 'strike' | 'hit') => void) | null = null;

  /** A replay shows a Showdown as it was: the haze through each hit, and a word for each Strike and hit. */
  private replayShowdown(t: number) {
    const { strikes, hits } = this.marks;
    if (!strikes.length && !hits.length) return;
    const from = this.markAt;
    this.markAt = t;
    for (const s of strikes) if (s > from && s <= t) this.onReplayMark?.('strike');
    for (const [h] of hits) if (h > from && h <= t) this.onReplayMark?.('hit');
    this.highway.fog = hits.some(([a, b]) => t >= a && t < b) ? 1 : 0;
  }

  /** Lays the highway out again after the layout changed without the canvas changing size (another input in use). */
  relayout() {
    this.resize();
  }

  /** Puts the lane labels on the deck under their lanes and tells the HUD where the highway is. */
  private placeKeys() {
    const pos = this.highway.padScreenPositions();
    if (!pos.length) return;
    // The labels stand just past the strike line; the multiplier has the deck's foot below them. Its
    // card grows with the text and the row with the window, so the row is lifted where they would
    // meet, and where the strike line leaves no room for that the card is made smaller.
    const deck = this.hud.dial.parentElement!;
    const cap = this.hud.keys[0]?.offsetHeight ?? 0;
    const below = this.hud.root.clientHeight - deck.offsetTop - deck.offsetHeight;
    const clear = cap * 0.75; // from the row's middle down to the card: half a key and a gap
    const usual = Math.max(84, Math.min(170, window.innerHeight * 0.142));
    const foot = this.highway.footRow(cap ? Math.max(usual, below + deck.offsetHeight + clear) : usual);
    // By touch there are no labels, and the card stands in the column at the side.
    const room = this.hud.root.clientHeight - foot[0].y - clear - below;
    const fit = cap && deck.offsetHeight ? Math.max(0.6, Math.min(1, room / deck.offsetHeight)) : 1;
    deck.style.setProperty('--deck-fit', fit.toFixed(3));
    foot.forEach((p, i) => {
      const key = this.hud.keys[i];
      if (key) key.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
    });
    const first = pos[0];
    const last = pos[pos.length - 1];
    const laneW = pos.length > 1 ? (last.x - first.x) / (pos.length - 1) : 90;
    this.hudWriter.place({ x: (first.x + last.x) / 2, y: first.y, laneW, width: laneW * pos.length });
  }

  /**
   * Takes over the settings that can change in the middle of a song: volume, audio offset, note
   * speed, rumble and the stage's graphics. Bindings are read when a song starts.
   */
  applySettings(s: Settings) {
    this.engine.offset = s.offsetMs / 1000;
    this.engine.volume = s.volume;
    this.highway.speed = highwaySpeed(s.trackSpeed);
    this.highway.setLook(laneLook(s));
    this.rumble.update(this.rumbleSettings(s));
    this.light?.update(s);
    const key = JSON.stringify(resolveGraphics(s.graphics));
    const venue = stageVenue(s.stage);
    if (key === this.graphicsKey && venue === this.venue) return;
    this.venue = venue;
    this.graphicsKey = key;
    if (this.stageHost) this.buildStage();
  }

  /**
   * Builds the stage with the newest graphics settings. A stage already on screen stays there until
   * the new one has drawn, so changing the graphics in the middle of a song never shows a black
   * frame; a new one still being built when the settings change again is dropped for the next.
   */
  private buildStage() {
    const pending = this.stage !== this.shownStage ? this.stage : null;
    pending?.dispose();
    const stage = takeSongStage(this.stageHost!, JSON.parse(this.graphicsKey), this.venue, {
      part: this.chart.part,
      avatars: this.avatars,
      ring: this.ring,
    });
    this.pace.reset();
    if (this.places) stage.setPlaces(this.places);
    if (this.isFrozen) stage.setRate('frozen');
    this.stage = stage;
    if (this.stageTaker) stage.capture(this.stageTaker);
    stage.ready.then(
      () => {
        if (this.stage !== stage) return;
        if (this.shownStage !== stage) this.shownStage?.dispose();
        this.shownStage = stage;
        this.stageSettled();
      },
      (err) => {
        console.warn('3D stage unavailable', err);
        this.stageSettled();
        if (this.stage !== stage) return;
        stage.dispose();
        this.stage = this.shownStage;
      },
    );
  }

  /**
   * Starts the run with its countdown. `from`: song time of its first moment, for a chart tested
   * from the middle. `leadIn`: how long the countdown is, s.
   */
  async start(from = 0, leadIn = LEAD_IN) {
    if (this.playback) {
      // A replay starts straight away, a moment before the song.
      this.seekTo(REPLAY_START);
      this.setPhase('playing');
      await this.engine.play(REPLAY_START, 0.05, this.rate);
      this.loop();
      return;
    }
    this.startAt = Math.max(0, from);
    this.show.from(this.startAt - leadIn);
    this.setPhase('countdown');
    await this.engine.play(this.startAt - leadIn, 0.05);
    this.loop();
  }

  /**
   * Starts a party's song so that its countdown begins at `at` (performance.now ms): every player
   * hears the first note at the same moment. A player whose song loaded late starts as far in as
   * the others already are.
   */
  async startTogether(at: number) {
    if (this.playback) return this.start();
    this.live = true;
    if (this.engine.ctx.state !== 'running') await this.engine.ctx.resume();
    // Lined up at the speakers: a player whose sound comes out later (Bluetooth, the desktop app's
    // own output) starts it that much earlier.
    const wait = (at - performance.now()) / 1000 - this.engine.heardLag();
    const from = -LEAD_IN + Math.max(0, -wait);
    this.startAt = 0;
    this.show.from(from);
    this.setPhase(from < 0 ? 'countdown' : 'playing');
    await this.engine.play(from, Math.max(0.02, wait));
    this.loop();
  }

  pause() {
    if (this.phase !== 'playing' && this.phase !== 'countdown') return;
    if (this.live) {
      if (this.menu) return;
      this.menu = true;
      // The song plays on, but the lanes are let go: under the menu no input reaches the song (a
      // controller's releases neither), and a hold would otherwise go on scoring to its end.
      if (this.phase === 'playing') this.recorder?.dropHolds(this.engine.time());
      for (let l = 0; l < this.chart.lanes; l++) this.rumble.sustainEnd(l);
      this.onMenu(true);
      return;
    }
    this.engine.pause(this.now());
    for (let l = 0; l < this.chart.lanes; l++) this.rumble.sustainEnd(l);
    this.rumble.overdriveEnd(true);
    this.setPhase('paused');
  }

  async resume() {
    if (this.playback) {
      if (this.phase === 'finished') this.seekTo(REPLAY_START);
      else if (this.phase !== 'paused') return;
      this.setPhase('playing');
      await this.engine.play(this.now(), 0.05, this.rate);
      return;
    }
    if (this.live) {
      if (!this.menu) return;
      this.menu = false;
      this.onMenu(false);
      return;
    }
    if (this.phase !== 'paused') return;
    // Rewind slightly so the player can re-enter the groove (as long at any speed).
    const at = Math.max(this.startAt - LEAD_IN, this.engine.time() - 1.5 * this.rate);
    this.forgiven = Math.max(this.forgiven, this.engine.time() + RESUME_GRACE);
    this.recorder!.dropHolds(this.engine.time());
    this.recorder!.rewind(at);
    await this.engine.play(at, 0.05, this.rate);
    this.highway.reset();
    this.lastCount = -1;
    this.show.from(at);
    this.setPhase(at < this.startAt ? 'countdown' : 'playing');
  }

  private setPhase(p: PlayPhase, countdown?: number) {
    this.phase = p;
    this.onPhase(p, countdown);
  }

  /**
   * A replay jumps to song time `t`: the session is rebuilt as it stood then, without a sound or a
   * flash for what was skipped, and the song carries on from there (or stays paused).
   */
  async seek(t: number) {
    if (!this.playback) return;
    const at = this.seekTo(t);
    if (this.phase === 'finished') {
      this.engine.pause();
      this.setPhase('paused');
    }
    if (this.phase === 'playing') await this.engine.play(at, 0.02, this.rate);
    else await this.engine.seek(at);
  }

  /** Puts the replay's session, the highway and the HUD where they stand at song time `t`. */
  private seekTo(t: number): number {
    const at = Math.max(REPLAY_START, Math.min(this.playback!.end, t));
    // A jump says nothing of the Strikes and hits it skips; the haze is as it stands at `at`.
    this.markAt = at;
    this.highway.fog = this.marks.hits.some(([from, to]) => at >= from && at < to) ? 1 : 0;
    this.session = this.playback!.seek(at);
    this.wire();
    this.highway.reset();
    this.show.from(at);
    this.hudWriter.reset(this.session.overdriveActive);
    return at;
  }

  /**
   * Hands every frame the stage draws to `take`, or stops with null (recording a video). A stage
   * rebuilt meanwhile hands its frames over too.
   */
  captureStage(take: ((frame: ImageBitmap) => void) | null) {
    this.stageTaker = take;
    this.stage?.capture(take);
    if (this.shownStage !== this.stage) this.shownStage?.capture(take);
  }

  /** Where the highway stands on its canvas (CSS pixels): the strike line, its foot and its width. */
  hudLayout() {
    const pos = this.highway.padScreenPositions();
    if (!pos.length) return null;
    const first = pos[0];
    const last = pos[pos.length - 1];
    const laneW = pos.length > 1 ? (last.x - first.x) / (pos.length - 1) : 90;
    return { x: (first.x + last.x) / 2, y: first.y, width: laneW * pos.length };
  }

  /** A replay's playback speed (1 = as played). The song's pitch follows it. */
  async setRate(rate: number) {
    if (!this.playback || rate === this.rate) return;
    this.rate = rate;
    if (this.phase === 'playing') await this.engine.play(this.now(), 0.02, rate);
  }

  /** A stretch of a Speed Up run was played without a mistake: the music goes on faster from here. */
  private faster(rate: number) {
    this.rate = rate;
    this.engine.setRate(rate);
    this.lastFeedback = { text: 'FASTER', kind: 'od', at: this.clock };
    this.hudWriter.feedback('FASTER', 'od');
    this.onSpeed?.(rate);
  }

  /** The miss that ends a No Miss run: everything stands still where it happened. */
  private endRun(at: number) {
    this.engine.windDown(this.now(), WIND_DOWN);
    for (let l = 0; l < this.chart.lanes; l++) this.rumble.sustainEnd(l);
    this.rumble.overdriveEnd(true);
    this.setPhase('out');
    this.onOut?.(Math.min(1, Math.max(0, at / this.chart.duration)));
  }

  private finish() {
    if (this.phase === 'finished' || this.phase === 'out') return;
    if (this.playback) this.playback.finish();
    else this.recorder!.end();
    // The last notes' windows close with the song, and one of them can still be missed.
    if (this.outAt !== null) return this.endRun(this.outAt);
    this.setPhase('finished');
    this.stage?.finale(FINALE_SECONDS);
    // The score of record is the run judged again from its inputs alone. Live, an input can reach
    // the session after a frame has already moved past its time, and be judged a few milliseconds
    // off; judged again, every input is taken at its own time, as a replay or a server would.
    const inputs = this.recorder?.take();
    this.onFinish(inputs ? replayResults(this.chart, inputs) : this.session.results(), inputs);
  }

  /** Whether the stage may be drawn smaller to keep the highway smooth (Settings, Dynamic resolution). */
  private get yields() {
    return (JSON.parse(this.graphicsKey) as GraphicsSettings).dynamicResolution;
  }

  private loop = () => {
    if (this.disposed || this.frames) return;
    this.raf = requestAnimationFrame(this.loop);
    if (this.frozen && this.phase === 'paused') {
      const now = performance.now();
      if (now - this.frozenFrame < 500) return;
      this.frozenFrame = now;
    }
    const t = this.now();
    const now = performance.now();
    const f = this.advance(t, now);
    const stage = this.stage;
    if (stage && !this.frozen && this.yields && this.pace.frame(now)) stage.relief(this.pace.level);
    if (stage && f.stage) {
      if (f.beat !== 'none') stage.beat(f.beat);
      stage.input(f.stage);
    }
    this.highway.render(t, this.session, f.pulse, this.clock);
    this.updateHud(t, f.beat);
    this.onFrame?.(t);
  };

  /**
   * Everything one frame moves on, but the drawing: the countdown, the session, the beats, the
   * rumble and how loud the music is. `now` is the clock it runs on (ms): the real one, or a video's.
   */
  private advance(t: number, now: number) {
    this.clock = now;
    // An interlude: the highway leaves, and the deck's controls with it (see .hud.interlude).
    const away = this.phase === 'playing' || this.phase === 'paused' || this.phase === 'out' ? highwayAway(t, this.interludes) : 0;
    if (away !== this.away) {
      if (away > 0.5 !== this.away > 0.5) this.hudWriter.interlude(away > 0.5);
      this.away = away;
    }
    this.highway.away = away;
    this.highway.awaySlide = !reducedMotion();
    if (this.phase === 'countdown') {
      const n = Math.ceil(this.startAt - t);
      if (t >= this.startAt) this.setPhase('playing');
      else if (n !== this.lastCount) {
        this.lastCount = n;
        this.onPhase('countdown', n);
      }
    }
    if (this.phase === 'playing') {
      if (this.playback) {
        this.playback.advance(t);
        this.replayShowdown(t);
        if (this.effects.length) this.applyEffects(t);
      } else {
        // A hit's Drain is recorded at its own time before the frame moves the run on to `t`, so the
        // score shown live is the score the run is judged again to.
        if (this.effects.length) this.applyEffects(t);
        this.recorder!.update(t);
        if (this.speedUp?.reach(t)) this.faster(this.speedUp.rate);
      }
      // Acted on here rather than as it happens: a miss is told of from the middle of judging.
      if (this.outAt !== null) this.endRun(this.outAt);
      else if (t > this.chart.duration + 0.5 && t > this.engine.duration) this.finish();
    }

    const f = this.show.frame(t, now, this.session.overdriveActive, !!this.stage);
    if (this.phase === 'playing' && this.session.overdriveActive)
      this.rumble.overdriveTick(this.session.overdrive / this.odMeterAtStart, f.beat);
    this.light?.frame(
      now,
      multiplierFor(this.session.streak) >= MAX_MULTIPLIER,
      this.session.overdriveActive,
      this.phase === 'playing' && f.beat !== 'none',
    );
    return f;
  }

  /**
   * Makes a replay's video frame by frame, as fast as the frames can be drawn rather than as the
   * song plays: the song is not played, its loudness is read from its samples, and everything moves
   * on the video's clock. Call once, before the first `renderFrame`.
   */
  beginFrames(clock: number) {
    if (!this.playback) return;
    this.frames = true;
    cancelAnimationFrame(this.raf);
    this.show.meter.setAnalyser(this.bufferBands() as unknown as AnalyserNode);
    this.show.restartClock(clock);
    this.seekTo(REPLAY_START);
    this.setPhase('playing');
  }

  /**
   * Moves the replay on to the frame of song time `t` at the video's clock `now` (ms), and asks the
   * stage for its picture of it, which it draws in its own worker while the page carries on with
   * the frame before (see `drawFrame`).
   */
  beginFrame(t: number, now: number): FrameJob {
    this.bands?.at(t);
    const f = this.advance(t, now);
    const picture = this.stage && f.stage && !this.disposed ? this.stage.step(now, f.stage, f.beat) : Promise.resolve(null);
    return { t, now, beat: f.beat, pulse: f.pulse, picture };
  }

  /**
   * Draws a frame begun with `beginFrame`: the highway and the HUD at once (`onHighway` is called
   * while the highway's picture is on its canvas), then resolves with the stage's picture (null
   * without a stage).
   */
  drawFrame(job: FrameJob, onHighway: () => void): Promise<ImageBitmap | null> {
    if (this.disposed) return Promise.resolve(null);
    this.highway.render(job.t, this.session, job.pulse, job.now);
    this.updateHud(job.t, job.beat);
    onHighway();
    return job.picture;
  }

  private bands: BufferAnalyser | null = null;
  private bufferBands() {
    const b = this.buffer;
    this.bands ??= new BufferAnalyser({
      sampleRate: b.sampleRate,
      channels: Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)),
    });
    return this.bands;
  }

  private updateHud(t: number, beat: Beat) {
    const inSong = this.phase === 'playing' || this.phase === 'paused';
    this.hudWriter.update(this.session, t, beat, { countdown: inSong, strike: !!this.strike });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.hudWriter.dispose();
    window.removeEventListener('resize', this.resize);
    this.observer.disconnect();
    this.hud.overdriveButton.removeEventListener('pointerdown', this.overdrivePress);
    this.unwire();
    this.touchInput?.dispose();
    this.input?.dispose();
    this.padInput?.dispose();
    this.rumble.dispose();
    this.light?.dispose();
    this.engine.stop();
    this.engine.onEnded = null;
    this.highway.dispose();
    if (this.shownStage !== this.stage) this.shownStage?.dispose();
    // The next song plays on the same stage (one that has made a video frame by frame no longer runs by itself).
    if (this.stage && !this.frames) keepSongStage(this.stage, JSON.parse(this.graphicsKey), this.venue);
    else this.stage?.dispose();
  }
}
