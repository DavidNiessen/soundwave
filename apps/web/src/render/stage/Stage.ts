import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { BandLevels } from '../../audio/bands';
import { PARTS, type Part } from '@soundwave/core/chart/types';
import type { GraphicsSettings, Level } from '../../game/graphics';
import type { Avatar } from '@soundwave/core/net/protocol';
import { loadCast, type Cast } from '../aurora/assets';
import { Figures } from '../aurora/figures';
import { Flames } from '../aurora/flames';
import { Ring, type RingPlace, type RingSeat } from '../aurora/ring';
import { Beams } from '../aurora/beams';
import { shared } from '../aurora/shared';
import { DEFAULT_VENUE, type VenueId } from '../venues/catalog';
import { FOCUS, Players, fetchPlayers, wornBy, type Player } from '../players/players';
import { buildVenue } from '../venues';
import type { Look, Venue, VenueFrame } from '../venues/types';
import { Director } from './Director';
import { LightShow, PALETTES, type ShowState } from './LightShow';
import { DEFAULT_LOOK, showIntensity, type StageLook } from './look';
import { Particles } from './Particles';
import { Pyro, type PyroBudget } from './pyro';

/** What sets one song's stage apart from another's: who is played and how everyone looks. */
export interface StageCast {
  /** The part being played: that band member gets the close-ups. */
  part?: Part;
  /** Players' looks: at each part, the character and colours of the player on it. */
  avatars?: Avatars;
  /** A Showdown: the players on a ring of podiums, in place of the band. */
  ring?: RingSeat[];
}

export interface StageOptions extends StageCast {
  mode: 'play' | 'menu';
  /** Where the show takes place (Moonrise when not given). */
  venue?: VenueId;
  /** How the player's stage looks (colours, brightness, show): see setLookOptions. */
  look?: StageLook;
}

/** The look of the player on each part (a part without one keeps the band member's own). */
export type Avatars = Partial<Record<Part, Avatar>>;

export interface StageFrame {
  beat: 'none' | 'beat' | 'downbeat';
  /** How busy the music is, 0..1. */
  intensity: number;
  overdrive: boolean;
  /** Seconds per bar, for pacing camera moves. */
  barSeconds: number;
}

/** Share of the moving heads lit, and particle budgets, per level. */
const BEAM_SHARE: Record<Level, number> = { off: 0, low: 0.34, medium: 0.67, high: 1 };
const SPARKS: Record<Level, number> = { off: 0, low: 2000, medium: 5000, high: 10000 };
const SMOKE: Record<Level, number> = { off: 0, low: 400, medium: 1200, high: 2400 };
const PYRO: Record<Level, PyroBudget> = {
  off: { stars: 0, shells: 0, comets: 0, gerbRate: 0, trailRate: 0, co2Rate: 0, embers: 0, puffs: 0 },
  low: { stars: 36, shells: 1, comets: 0.5, gerbRate: 50, trailRate: 25, co2Rate: 20, embers: 4, puffs: 1 },
  medium: { stars: 70, shells: 2, comets: 1, gerbRate: 120, trailRate: 45, co2Rate: 45, embers: 10, puffs: 2 },
  high: { stars: 120, shells: 3, comets: 1, gerbRate: 220, trailRate: 70, co2Rate: 70, embers: 18, puffs: 3 },
};
/** Low fog rolling off the deck in quiet passages, puffs a second (none on low settings). */
const FOG: Record<Level, number> = { off: 0, low: 0, medium: 6, high: 12 };
const EXPOSURE = 0.86;
/** The stage's picture, as a share of its size, at each step back for the highway (see setRelief). */
const RELIEF_SCALE = [1, 0.8, 0.8, 0.6];

/** A pulse `age` seconds old: it swells to full strength over `attack` seconds, then rings out. */
function swell(age: number, attack: number, decay: number): number {
  const x = Math.min(1, age / attack);
  return x * x * (3 - 2 * x) * Math.exp(-Math.max(0, age - attack) * decay);
}

/**
 * The 3D stage in real time: a venue (see venues/), and in it a band and a crowd that move with the
 * beat, moving-head beams, sparks, smoke and flames, a light show that follows the music
 * and a camera director that cuts to it. The venue brings the place; everything here is shared.
 */
export class Stage {
  /**
   * Builds the stage on `canvas`: a page's own canvas, or one handed to a worker (see stageHost),
   * where it runs beside the page instead of in it. Nothing here touches the page.
   */
  static async create(canvas: HTMLCanvasElement | OffscreenCanvas, g: GraphicsSettings, opts: StageOptions): Promise<Stage> {
    // Everyone the stage opens with is there from its first frame.
    const people = opts.ring?.length ? opts.ring : PARTS.map((part) => ({ part, avatar: opts.avatars?.[part] }));
    const [cast] = await Promise.all([loadCast(), fetchPlayers(people)]);
    const focus = opts.part === 'vocals' ? 'vox' : opts.part;
    const venue = await buildVenue(opts.venue ?? DEFAULT_VENUE, {
      g,
      menu: opts.mode === 'menu',
      part: opts.part,
      focus,
      cast,
      characters: Object.keys(cast.crowd.data.characters),
    });
    return new Stage(canvas, venue, cast, g, opts);
  }

  /** The camera's director: the band's, or a Showdown ring's while there is one. */
  director: Director;
  private bandDirector: Director;
  /** Bass, middle and treble as the page meters them (see BandMeter). */
  private readonly bandsIn: BandLevels = { low: 0.25, mid: 0.25, high: 0.2 };
  /** The canvas's size on the page, in CSS pixels, and the screen's pixel ratio. */
  private size = { width: 1280, height: 720, dpr: 1 };
  /** Height of the picture as drawn, in pixels. */
  private pixels = 720;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.3, 4000);
  private composer: EffectComposer | null = null;
  private show: LightShow;
  private readonly beams: Beams;
  private readonly crowd: Figures;
  private readonly band = new Players();
  /** The band members, by part, for dressing them as the players. */
  private players: Player[] = [];
  /** A Showdown's ring of players (see StageOptions.ring), or null for the band. */
  private ring: Ring | null = null;
  private ringPlayers: Players | null = null;
  /** A level surface's mirror image (see Venue.mirror): the scene drawn once more from below it. */
  private mirror: THREE.WebGLRenderTarget | null = null;
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private readonly flames: Flames | null = null;
  /** Seconds of finale left, the time to its next salvo, and how many it has fired. */
  private finaleLeft = 0;
  /** The menus' stage: no drifting smoke, and its pyro only fires in a drop. */
  private readonly menu: boolean;
  /** Seconds left of a drop tried out in the stage browser (see drop). */
  private dropLeft = 0;
  private finaleNext = 0;
  private finaleShot = 0;
  private readonly sparks: Particles;
  private readonly smoke: Particles;
  private readonly pyro: Pyro;
  /** Salvos fired so far: each picks its bursts in turn. */
  private salvo = 0;
  /** Low fog: how much is rolling off the deck now, 0..1. */
  private fog = 0;
  private readonly owned: { dispose(): void }[] = [];
  private readonly looks: Look[];
  private readonly key = new THREE.Color();
  private readonly accent = new THREE.Color();
  private readonly wash = new THREE.Color();
  private readonly frame: VenueFrame;
  private lastFrame = performance.now();
  private lastRender = 0;
  private frameAvg = 16;
  private dynScale = 1;
  private sinceResize = 0;
  private beatPeriod = 0.5;
  private lastBeatAt = 0;
  private beats = 0;
  private energy = 0.3;
  /** Beat and bar pulses, bass and beats as the scene sees them: eased, never stepping. */
  private pulse = 0;
  private barPulse = 0;
  private low = 0;
  private mid = 0;
  private high = 0;
  /** Seconds since the last beat and bar, and what was left of the pulse before them. */
  private beatAge = 9;
  private barAge = 9;
  private pulseTail = 0;
  private barTail = 0;
  private beatClock = 0;
  /** How far the clock is from the beat last heard, still to be made up. */
  private beatDrift = 0;
  private pendingBeat: StageFrame['beat'] = 'none';
  private disposed = false;
  /** The band member picked out (the part being played). */
  private focus?: string;
  /** The player's stage: colours, brightness, haze, beams, show, crowd and pyro. */
  private look: StageLook = DEFAULT_LOOK;
  /** The newest frame of the player's video on the screens. */
  private screenTex: THREE.Texture | null = null;

  private constructor(
    private readonly canvas: HTMLCanvasElement | OffscreenCanvas,
    private readonly venue: Venue,
    cast: Cast,
    private g: GraphicsSettings,
    opts: StageOptions,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: g.antialias, powerPreference: 'high-performance', alpha: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = venue.exposure ?? EXPOSURE;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    if (venue.background) this.renderer.setClearColor(new THREE.Color(...venue.background));
    // A graphics context can be taken away (driver reset, GPU under pressure). Asking to keep it
    // lets the browser hand it back, and the renderer rebuilds what it needs.
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored as EventListener);
    const menu = opts.mode === 'menu';
    this.menu = menu;
    this.show = new LightShow(menu);
    this.bandDirector = new Director(venue.shots, menu ? 'calm' : 'auto', 7, menu);
    this.director = this.bandDirector;
    this.looks = venue.looks;
    this.owned.push(venue);
    this.scene.add(venue.root);

    this.crowd = new Figures(cast.crowd);
    this.crowd.add(venue.audience);
    // Dressed before they are added, so nobody is seen changing.
    this.players = venue.players;
    if (opts.avatars) this.setAvatars(opts.avatars);
    this.band.add(venue.players);
    this.focus = opts.part === 'vocals' ? 'vox' : opts.part;
    if (opts.ring?.length) this.setRing(opts.ring);
    this.scene.add(this.crowd.group, this.band.group);
    this.owned.push(this.crowd, this.band);

    // Lighter settings keep an even share of the moving heads.
    const share = BEAM_SHARE[g.beams];
    this.beams = new Beams(venue.fixtures.filter((_, i) => Math.floor((i + 1) * share) > Math.floor(i * share)));
    this.scene.add(this.beams.group);
    this.owned.push(this.beams);

    // The menus' stage has its pyro too, for a drop tried out in the stage browser (see drop): it
    // costs nothing while nothing burns.
    if (SPARKS[g.effects] && venue.flames?.length) {
      this.flames = new Flames(venue.flames);
      this.scene.add(this.flames.mesh);
      this.owned.push(this.flames);
    }
    this.sparks = new Particles(SPARKS[g.effects] || 1, 'sparks');
    this.smoke = new Particles(SMOKE[g.effects] || 1, 'smoke');
    this.pyro = new Pyro(this.sparks.sim, this.smoke.sim, PYRO[g.effects]);
    this.pyro.gravity = venue.sparkGravity ?? -9;
    // A burst lights the room in its colour (see roomLights), unless a brighter one still does.
    this.pyro.onBurst = (x, y, z, c, strength) => {
      const b = shared.uBurst.value;
      if (strength < b.w * 0.8) return;
      b.set(x, y, z, strength);
      shared.uBurstCol.value.setRGB(c.r, c.g, c.b).lerp(WHITE, 0.3).multiplyScalar(0.9);
    };
    this.scene.add(this.sparks.mesh, this.smoke.mesh);
    this.owned.push(this.sparks, this.smoke);

    if (venue.mirror && (g.lights === 'medium' || g.lights === 'high')) {
      this.mirror = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
      this.owned.push(this.mirror);
    }

    this.setLook(this.looks[0], 1);
    this.setLookOptions(opts.look ?? DEFAULT_LOOK);
    this.frame = {
      dt: 0,
      time: 0,
      beat: 'none',
      clock: 0,
      beats: 0,
      pulse: 0,
      barPulse: 0,
      low: 0,
      mid: 0,
      high: 0,
      energy: 0.3,
      show: this.show.state,
      key: this.key,
      accent: this.accent,
      wash: this.wash,
      finale: 0,
      camera: this.camera,
      height: 720,
      band: this.band,
      shot: this.director.shot.name,
    };
    if (g.glow) this.buildComposer();
    this.applySize();
  }

  /**
   * Compiles every shader the stage uses, in parallel where the browser can, so the first frame does
   * not stop for them. A shader the first frame had to compile itself would hold up the whole GPU
   * process for the time it takes, and with it every other picture on the page (the menus, the
   * loading screen), not only this worker.
   *
   * Shaders are compiled for where they draw: with glow on, the scene is drawn into the glow's
   * buffer rather than the screen (no tone mapping there, linear colour: different shaders), and the
   * mirror into a buffer of its own. The glow's passes are compiled too.
   */
  async prepare(): Promise<void> {
    const r = this.renderer;
    this.bind();
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    const jobs: Promise<unknown>[] = [];
    const compile = (scene: THREE.Object3D, camera: THREE.Camera, target: THREE.WebGLRenderTarget | null) => {
      r.setRenderTarget(target);
      jobs.push(r.compileAsync(scene, camera));
    };
    compile(this.scene, this.camera, this.composer ? this.composer.renderTarget1 : null);
    if (this.mirror) compile(this.scene, this.camera, this.mirror);
    for (const o of hidden) o.visible = false;
    if (this.composer) {
      // Each pass draws a full-screen quad: into the glow's buffers, and the last one onto the screen.
      const quad = new THREE.PlaneGeometry(2, 2);
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const intoBuffers = new THREE.Scene();
      const ontoScreen = new THREE.Scene();
      for (const pass of this.composer.passes)
        for (const material of passMaterials(pass))
          (pass instanceof OutputPass ? ontoScreen : intoBuffers).add(new THREE.Mesh(quad, material));
      compile(intoBuffers, camera, this.composer.renderTarget1);
      compile(ontoScreen, camera, null);
      jobs.push(Promise.all(jobs).finally(() => quad.dispose()));
    }
    r.setRenderTarget(null);
    await Promise.all(jobs).catch(() => undefined);
  }

  /** The latest levels of whatever is playing (see BandMeter). */
  setBands(b: Readonly<BandLevels>) {
    this.bandsIn.low = b.low;
    this.bandsIn.mid = b.mid;
    this.bandsIn.high = b.high;
  }

  /** The player's stage: takes effect at once, the colours easing over. */
  setLookOptions(look: StageLook) {
    this.look = look;
    this.crowd.group.visible = look.crowd;
    this.renderer.toneMappingExposure = (this.venue.exposure ?? EXPOSURE) * look.brightness;
    if (!look.pyro) this.flames?.hold(this.show.state.time, false);
  }

  /**
   * The look's light over the venue's own: its haze, and how lit the venue is (its far haze and the
   * lights along a shore). The venue sets these every frame (bind), so they are scaled after it. The
   * sky, the moon, the painted forms and a video on the screens are Moonrise's own shaders: the other
   * venues do not read them.
   */
  private applyVenueLight() {
    const v = this.look.venue;
    const lit = Math.min(1, v);
    const sky = this.look.sky;
    shared.uSkyLevel.value = sky === 'black' ? 0.02 : 0.12 + 0.88 * lit;
    shared.uAuroraLevel.value = sky === 'aurora' ? 9 : 1;
    shared.uCloudLevel.value = sky === 'aurora' ? 0.25 : 1;
    shared.uHazeFar.value.multiplyScalar(0.15 + 0.85 * lit);
    shared.uMoonCol.value.copy(BASE_MOON).multiplyScalar(0.1 + 0.9 * v);
    for (const c of shared.uShoreCol.value) c.multiplyScalar(0.1 + 0.9 * v);
    shared.uHazeDensity.value *= this.look.haze;
    shared.uVenueLevel.value = v;
    shared.uScreenVideoTurn.value = this.look.screenTurn;
    shared.uScreenVideoMirror.value = this.look.screenMirror ? 1 : 0;
    // The video is this stage's own: two stages can be up at once (the menus' and a song's).
    shared.uScreenVideo.value = this.screenTex;
    shared.uScreenVideoOn.value = this.screenTex ? 1 : 0;
    if (this.screenTex) {
      const img = this.screenTex.image as ImageBitmap;
      shared.uScreenVideoAspect.value = img.width / Math.max(1, img.height);
    }
    // Moonrise's arches take the player's own colours (they keep their own with the show's).
    const own = this.look.colors;
    shared.uPaintMix.value = own ? 0.85 : 0;
    if (own) {
      shared.uPaintA.value.setRGB(...own.wash);
      shared.uPaintB.value.setRGB(...own.accent);
      shared.uPaintC.value.setRGB(...own.key);
    }
  }

  /** A video on the screens: its newest frame, or null to show the show's own pictures again. */
  setScreenFrame(frame: ImageBitmap | null) {
    if (!frame) {
      this.screenTex?.dispose();
      (this.screenTex?.image as ImageBitmap | undefined)?.close();
      this.screenTex = null;
      return;
    }
    if (!this.screenTex) {
      this.screenTex = new THREE.Texture(frame);
      this.screenTex.colorSpace = THREE.SRGBColorSpace;
      this.screenTex.generateMipmaps = false;
      this.screenTex.minFilter = THREE.LinearFilter;
    } else {
      (this.screenTex.image as ImageBitmap).close();
      this.screenTex.image = frame;
    }
    this.screenTex.needsUpdate = true;
  }

  /**
   * Makes a stage that has played a song ready for the next: the band member picked out, the looks,
   * the ring, and a show that starts from the beginning with nothing left burning in the air.
   */
  recast({ part, avatars = {}, ring }: StageCast) {
    this.focus = part === 'vocals' ? 'vox' : part;
    for (const p of this.players) p.spot = p.part === this.focus ? FOCUS : 1;
    this.setAvatars(avatars);
    this.show = new LightShow(this.menu);
    this.frame.show = this.show.state;
    this.venue.shots = this.venue.shotsFor(part);
    this.bandDirector = new Director(this.venue.shots, this.menu ? 'calm' : 'auto', 7, this.menu);
    this.setRing(ring ?? null);
    this.pyro.clear();
    this.flames?.hold(0, false);
    this.finaleLeft = this.dropLeft = this.finaleNext = this.finaleShot = this.salvo = 0;
    this.fog = this.pulse = this.barPulse = this.pulseTail = this.barTail = 0;
    this.beatAge = this.barAge = 9;
    this.beatClock = this.beats = this.beatDrift = this.lastBeatAt = 0;
    this.beatPeriod = 0.5;
    this.pendingBeat = 'none';
    this.energy = 0.3;
    this.setRelief(0);
    this.lastFrame = performance.now();
    this.lastRender = 0;
    this.frameAvg = 16;
    shared.uBurst.value.w = 0;
    this.setLook(this.looks[0], 1);
  }

  /** How far the stage has stepped back for the highway: a smaller picture first, then half the frames. */
  private relief = 0;
  setRelief(level: number) {
    if (level === this.relief) return;
    this.relief = level;
    this.applySize();
  }

  overdriveStart() {
    this.show.overdriveStart();
  }

  /**
   * Puts a Showdown's players on a ring of podiums in place of the band (the island, its steps and
   * podiums and the speaker stacks on it make way), or brings the band back (null or nobody).
   * The camera's shots go with it: the ring's, or the band's.
   */
  setRing(seats: RingSeat[] | null) {
    if (this.ring) {
      this.scene.remove(this.ring.group, this.ringPlayers!.group);
      this.ring.dispose();
      this.ringPlayers!.dispose();
      this.ring = this.ringPlayers = null;
    }
    const way = this.venue.ring;
    const on = !!seats?.length && !!way;
    way?.makeWay(on);
    this.band.group.visible = !on;
    if (!on || !way) {
      this.director = this.bandDirector;
      return;
    }
    const players = new Players();
    players.setHeightPx(this.pixels);
    const ring = new Ring(seats!, way.deck, players);
    this.ring = ring;
    this.ringPlayers = players;
    this.scene.add(ring.group, players.group);
    // The band's own shots have nobody to film: the ring's take their place. The menu keeps to the ring's.
    const shots = ring.shots();
    this.director = this.menu
      ? new Director(
          // Not over this player's shoulder: in a menu they stand behind its panels at the left.
          shots.filter((x) => x.name !== 'ring-me').map((x) => ({ ...x, calm: true })),
          'calm',
          7,
          true,
          'ring',
        )
      : new Director([...this.venue.shots.filter((x) => !/^(band|close)/.test(x.name)), ...shots], 'auto', 7, false, 'ring');
  }

  /** A Showdown's board as it stands (see Ring.setPlaces). */
  setPlaces(places: RingPlace[]) {
    this.ring?.setPlaces(places);
  }

  /** A Showdown Strike from one player to another, landing in `ms` milliseconds. */
  strike(from: string, to: string, ms: number) {
    this.ring?.strike(from, to, ms);
  }

  /**
   * Keeps the camera on one part's band member (while a player dresses them), or lets it roam again
   * (null). `shift`: how far right of the middle they stand in the picture, as a share of its width
   * (the menus beside them take the left).
   */
  lookAt(part: Part | null, shift = 0) {
    this.director.hold(part ? `band-${part}` : null);
    this.shift = part ? shift : 0;
    this.frameShift();
  }

  /** A share of the picture's width the view is moved by, so the held subject stands off-centre. */
  private shift = 0;
  private frameShift() {
    const { width: w, height: h } = this.size;
    if (this.shift) this.camera.setViewOffset(w, h, -this.shift * w, 0, w, h);
    else this.camera.clearViewOffset();
  }

  /** Dresses each part's band member as the player on that part, or as themselves where nobody is. */
  setAvatars(avatars: Avatars) {
    for (const p of this.players) {
      const a = avatars[(p.part === 'vox' ? 'vocals' : p.part) as Part];
      Object.assign(p, wornBy(a, p.part));
      this.band.restyle(p);
    }
  }

  /**
   * A drop on the menus' stage, as the stage browser's Test the drop asks for: everything fires as
   * when overdrive starts in a song, and for `seconds` the flame jets keep time on the stage's own
   * beat (the menus hear none). The show runs at full tilt meanwhile from its input (see menuStage).
   */
  drop(seconds: number) {
    this.show.overdriveStart(true);
    this.dropLeft = seconds;
  }

  /**
   * The song is over: for `seconds` the flame jets burn in one long burst, the fireworks go off
   * one salvo after another and the crowd applauds.
   */
  finale(seconds = 4) {
    this.show.finale();
    this.finaleLeft = seconds;
    this.finaleNext = 0.35;
    this.finaleShot = 0;
  }

  private readonly onContextLost = (e: Event) => e.preventDefault();
  private readonly onContextRestored = () => this.applySize();

  /** The canvas's size on the page (CSS pixels) and the screen's pixel ratio. */
  setSize(width: number, height: number, dpr: number) {
    if (width === this.size.width && height === this.size.height && dpr === this.size.dpr) return;
    this.size = { width: Math.max(1, width), height: Math.max(1, height), dpr: dpr || 1 };
    this.applySize();
  }

  private applySize() {
    const { width: w, height: h, dpr } = this.size;
    const ratio = Math.min(2, dpr) * this.g.resolution * this.dynScale * RELIEF_SCALE[this.relief];
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(ratio);
    this.composer?.setSize(w, h);
    this.pixels = h * ratio;
    this.band.setHeightPx(this.pixels);
    this.ringPlayers?.setHeightPx(this.pixels);
    this.mirror?.setSize(Math.max(1, Math.round((w * ratio) / 2)), Math.max(1, Math.round((h * ratio) / 2)));
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.frameShift();
  }

  /**
   * One frame. Respects the frame-rate cap and adapts the resolution when frames run long; a frame
   * of a video (`f.now` given) is drawn on that clock, always, and at the resolution set.
   */
  render(f: StageFrame & { now?: number }) {
    if (this.disposed) return;
    const exact = f.now !== undefined;
    const now = f.now ?? performance.now();
    if (!exact) this.frameAvg += (Math.min(100, now - this.lastFrame) - this.frameAvg) * 0.05;
    this.lastFrame = now;
    if (f.beat !== 'none') {
      const t = now / 1000;
      if (this.lastBeatAt && t - this.lastBeatAt < 1.5) this.beatPeriod += (t - this.lastBeatAt - this.beatPeriod) * 0.3;
      this.lastBeatAt = t;
    }
    // Beats and bars must reach the show even on frames the cap skips.
    this.pendingBeat =
      f.beat === 'downbeat' || this.pendingBeat === 'downbeat'
        ? 'downbeat'
        : f.beat === 'beat' || this.pendingBeat === 'beat'
          ? 'beat'
          : 'none';
    const cap = this.relief >= 2 ? Math.min(30, this.g.fpsCap || 30) : this.g.fpsCap;
    if (!exact && cap && now - this.lastRender < 1000 / cap - 2) return;
    const dt = Math.min(0.1, (now - (this.lastRender || now)) / 1000) || 1 / 60;
    this.lastRender = now;
    if (!exact) this.adaptResolution(dt);
    const beat = this.pendingBeat;
    this.pendingBeat = 'none';
    // The clock everything moves to runs by itself at the music's tempo and is drawn toward each
    // beat as it is heard, so it keeps going through silence, menus and passages where the beats
    // come unevenly or not at all, and never jumps or stands still.
    const step = dt / Math.max(0.2, this.beatPeriod);
    if (beat !== 'none') this.beatDrift = Math.round(this.beatClock) - this.beatClock;
    const advance = Math.max(step * 0.4, step + this.beatDrift * Math.min(1, dt * 8));
    this.beatDrift -= advance - step;
    this.beatClock += advance;
    const beatsBefore = this.beats;
    this.beats = Math.floor(this.beatClock);
    // In a drop with no beats heard (the menus), the jets go on the stage's own clock.
    let jetBeat = beat;
    if (this.dropLeft > 0) {
      this.dropLeft -= dt;
      if (beat === 'none' && this.beats !== beatsBefore) jetBeat = this.beats % 4 === 0 ? 'downbeat' : 'beat';
    }
    const bands = this.bandsIn;
    const look = this.look;
    const intensity = showIntensity(look, f.intensity);
    for (const e of this.show.update({ dt, beat, intensity, bands, overdrive: f.overdrive })) {
      if (!look.pyro) continue;
      if (e.type === 'fireworks') this.fireworks(e.which);
      else this.co2(e.strength);
    }
    // In overdrive the jets keep time: all of them on the bar, every other one on the beats between.
    if (this.flames && look.pyro && this.finaleLeft <= 0 && this.show.state.overdrive > 0.5 && jetBeat !== 'none') {
      const turn = this.beats;
      if (jetBeat === 'downbeat') this.fireJets(() => true, 0.9);
      else this.fireJets((i) => (i + turn) % 2 === 0, 0.55);
    }
    // The finale: salvos in turn (the middle, the sides, the lot), with smoke on every third.
    if (this.finaleLeft > 0) {
      this.finaleLeft -= dt;
      this.finaleNext -= dt;
      if (this.finaleNext <= 0 && look.pyro) {
        this.finaleNext = 0.42;
        this.fireworks((['center', 'sides', 'all'] as const)[this.finaleShot % 3]);
        if (this.finaleShot % 3 === 2) this.co2(0.8);
        this.finaleShot++;
      }
    }
    this.crowd.clap.value = this.finaleLeft > 0 ? 1 : 0;
    // Through the finale the jets burn without a break, and are let go as it ends.
    if (this.flames) {
      const was = this.flames.holding;
      this.flames.hold(this.show.state.time, this.finaleLeft > 0 && look.pyro);
      if (!was && this.flames.holding) for (const [x, y, z] of this.venue.flames ?? []) this.pyro.burn(x, y, z, this.finaleLeft);
      if (was && !this.flames.holding) for (const [x, y, z] of this.venue.flames ?? []) this.pyro.flame(x, y, z, 0.6);
    }
    // Fire flickers, and so does the light it throws.
    const t = this.show.state.time;
    shared.uFire.value = (this.flames?.glow(t) ?? 0) * (0.86 + 0.14 * Math.sin(t * 23) * Math.sin(t * 37 + 1));
    // Low fog in quiet passages: it gathers slowly and thins as the music picks up.
    this.fog += ((this.show.state.level === 'calm' ? 1 : 0) - this.fog) * Math.min(1, dt * 0.25);
    this.pyro.drift(dt, this.venue.co2, (this.menu ? 0 : FOG[this.g.effects]) * this.fog, TMP_C.copy(this.wash).lerp(WHITE, 0.8));
    this.pyro.update(dt);
    this.sparks.update(dt, this.venue.sparkGravity ?? -9);
    this.smoke.update(dt, 1);
    shared.uBurst.value.w *= Math.exp(-dt * 1.6);
    this.director.update(dt, beat === 'downbeat', this.show.state.level, f.barSeconds);
    this.energy += (intensity - this.energy) * Math.min(1, dt * 1.2);
    this.beatAge += dt;
    this.barAge += dt;
    if (beat !== 'none') {
      this.beatAge = 0;
      this.pulseTail = this.pulse;
    }
    if (beat === 'downbeat') {
      this.barAge = 0;
      this.barTail = this.barPulse;
    }
    this.bind();
    this.applyShow(this.show.state, bands, dt);
    const fr = this.frame;
    Object.assign(fr, {
      dt,
      time: this.show.state.time,
      beat,
      clock: this.beatClock,
      beats: this.beats,
      pulse: this.pulse,
      barPulse: this.barPulse,
      low: this.low,
      mid: this.mid,
      high: this.high,
      energy: this.energy,
      finale: Math.max(0, this.finaleLeft),
      shot: this.director.shot.name,
      height: this.renderer.domElement.height,
    });
    this.venue.update(fr);
    if (this.ring) {
      this.ring.update(dt, this.pulse, this.sparks);
      // No band member's light pools on the deck; its rings of light spread from the ring's middle.
      // (Set every frame: the shaders' values are shared by every stage drawn here.)
      for (const v of shared.uBand.value) v.set(0, -100, 0);
      const { center, rx, rz } = this.ring.layout;
      shared.uIsland.value.set(center[0], center[2], rx, rz);
    }

    const pose = this.director.pose();
    const shot = this.director.shot.name;
    const raised = this.ring ? this.ring.raised(shot) : (this.venue.cameraLift?.(shot) ?? 0);
    pose.pos[1] += raised;
    pose.target[1] += raised;
    this.camera.position.set(...pose.pos);
    this.camera.lookAt(...pose.target);
    const vfov = (2 * Math.atan(Math.tan((pose.hfov * Math.PI) / 360) / this.camera.aspect) * 180) / Math.PI;
    if (Math.abs(vfov - this.camera.fov) > 0.01) {
      this.camera.fov = vfov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
    this.crowd.focus(this.camera.position);
    const scale = this.renderer.domElement.height / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.beams.update(this.camera, scale);
    if (this.venue.pools !== undefined) this.beams.pools(this.venue.pools);
    else for (const c of shared.uPoolCol.value) c.setRGB(0, 0, 0);
    if (this.smoke.mesh.visible) this.beams.light(this.smoke.beams.pos, this.smoke.beams.dir, this.smoke.beams.col);
    this.sparks.setScale(scale);
    this.smoke.setScale(scale);
    this.renderMirror();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  /**
   * Draws what a level surface mirrors (a lake, a wet floor) as seen from the camera's own
   * reflection under it (the audience, the band and the beams are left out: they are costly and
   * hardly show). The surface then looks each of its points up in that picture.
   */
  private renderMirror() {
    const mirror = this.mirror;
    shared.uMirrorOn.value = mirror ? 1 : 0;
    if (!mirror || !this.venue.mirror) return;
    const level = this.venue.mirror.level;
    shared.uWaterLevel.value = level;
    const cam = this.mirrorCamera;
    const main = this.camera;
    cam.fov = main.fov;
    cam.aspect = main.aspect;
    cam.near = main.near;
    cam.far = main.far;
    // The reflection is framed as the picture is, off-centre too.
    if (main.view?.enabled) {
      const v = main.view;
      cam.setViewOffset(v.fullWidth, v.fullHeight, v.offsetX, v.offsetY, v.width, v.height);
    } else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    const pos = main.position;
    const ahead = TMP_V.set(0, 0, -1).applyQuaternion(main.quaternion).add(pos);
    cam.position.set(pos.x, 2 * level - pos.y, pos.z);
    cam.up.set(0, -1, 0);
    cam.lookAt(ahead.x, 2 * level - ahead.y, ahead.z);
    cam.updateMatrixWorld();
    shared.uMirrorMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix)
      .multiply(cam.matrixWorldInverse);
    const left = [this.crowd.group, this.band.group, this.ringPlayers?.group, this.beams.group, ...(this.venue.mirror.hide ?? [])].filter(
      (o): o is THREE.Object3D => !!o?.visible,
    );
    for (const o of left) o.visible = false;
    // A mirror surface drawn into its own picture must not read that picture (a feedback loop the
    // GPU refuses): in this pass it does not mirror.
    shared.uMirrorOn.value = 0;
    shared.uMirrorMap.value = null;
    this.renderer.setRenderTarget(mirror);
    this.renderer.render(this.scene, cam);
    this.renderer.setRenderTarget(null);
    for (const o of left) o.visible = true;
    shared.uMirrorOn.value = 1;
    shared.uMirrorMap.value = mirror.texture;
  }

  /** Dev diagnostics. */
  debugInfo() {
    return {
      frameMs: +this.frameAvg.toFixed(1),
      people: this.crowd.count,
      detailed: this.crowd.detailed,
      peopleTriangles: Math.round(this.crowd.triangles + (this.ringPlayers ?? this.band).triangles),
      shot: this.director.shot.name,
      level: this.show.state.level,
      scale: this.dynScale,
      size: [this.renderer.domElement.width, this.renderer.domElement.height],
      calls: this.renderer.info.render.calls,
      // Pyro in flight (sparks and smoke puffs drawn).
      sparks: this.sparks.mesh.geometry.instanceCount,
      smoke: this.smoke.mesh.geometry.instanceCount,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.setRing(null);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored as EventListener);
    for (const o of this.owned) o.dispose();
    this.setScreenFrame(null);
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  /**
   * The shared uniforms that hold still for this stage: where the players stand, who is picked out,
   * and the venue's own. Set every frame, since two stages (the menus' and a song's) can be up at
   * once while one hands over to the other.
   */
  private bind() {
    ['lead', 'vox', 'bass', 'drums'].forEach((key, i) => {
      shared.uBand.value[i].set(...(this.venue.band[key] ?? [0, -100, 0]));
      shared.uFeature.value[i] = !this.focus ? 0.6 : key === this.focus ? 1 : 0.4;
    });
    this.venue.bind();
    this.applyVenueLight();
  }

  // ------------------------------------------------------------------ show → scene
  private setLook(look: Look, k: number) {
    this.key.lerp(TMP_C.setRGB(...look.key), k);
    this.accent.lerp(TMP_C.setRGB(...look.accent), k);
    this.wash.lerp(TMP_C.setRGB(...look.wash), k);
  }

  private applyShow(s: ShowState, bands: Readonly<BandLevels>, dt: number) {
    const t = s.time;
    const index = PALETTES.indexOf(s.palette);
    const looks = this.looks;
    const ease = (rate: number) => Math.min(1, dt * rate);
    const look = this.look;
    const own = look.colors;
    // The player's own colours stay, the key and accent trading places as the show moves on; else the
    // venue's looks. Overdrive hands over a rainbow palette of its own: take its colours as they are.
    this.setLook(
      index < 0
        ? { key: s.palette.key, accent: own?.accent ?? looks[0].accent, wash: own?.wash ?? s.palette.wash }
        : own
          ? index % 2
            ? { key: own.accent, accent: own.key, wash: own.wash }
            : own
          : looks[index % looks.length],
      ease(1.1),
    );
    // Everything reaches the scene at full strength but never as a step: a beat swells to its peak
    // over a few frames and rings out, picking up from whatever was left of the one before; the
    // bass, middle and treble are followed closely on the way up and let go more slowly; and
    // (below) every beam eases to its level, colour and angle.
    // Without flashes the beat still moves the lights, at a third of the strength.
    const flash = look.flashes ? 1 : 0.35;
    this.pulse = Math.max(this.pulseTail * Math.exp(-this.beatAge * 9), swell(this.beatAge, 0.07, 4.5) * flash);
    this.barPulse = Math.max(this.barTail * Math.exp(-this.barAge * 5), swell(this.barAge, 0.09, 1.7) * flash);
    this.low += (bands.low - this.low) * ease(bands.low > this.low ? 20 : 5);
    this.mid += (bands.mid - this.mid) * ease(bands.mid > this.mid ? 20 : 5);
    this.high += (bands.high - this.high) * ease(bands.high > this.high ? 20 : 6);
    const washLevel = 0.55 + 0.25 * this.low + 0.2 * this.barPulse + 0.2 * s.overdrive;
    shared.uTime.value = t;
    shared.uBeat.value = this.beatClock;
    shared.uPulse.value = this.pulse;
    shared.uBarPulse.value = this.barPulse;
    shared.uEnergy.value = Math.min(1, this.energy + 0.4 * s.overdrive);
    shared.uLow.value = this.low;
    shared.uMid.value = this.mid;
    shared.uHigh.value = this.high;
    shared.uDrive.value = s.overdrive;
    shared.uPeak.value += (Math.max(s.level === 'peak' ? 1 : 0, s.overdrive) - shared.uPeak.value) * ease(3);
    shared.uKey.value.copy(this.key);
    shared.uAccent.value.copy(this.accent);
    // The venue's washes and screens dim with the look's venue light; the beams do not.
    shared.uWash.value.copy(this.wash).multiplyScalar(look.venue);
    shared.uScreenLevel.value = (0.62 + 0.16 * washLevel + 0.18 * this.barPulse) * (0.08 + 0.92 * Math.min(1.2, look.venue));
    shared.uFlash.value = 0;
    shared.uHazeNear.value
      .setRGB(...(this.venue.hazeNear ?? HAZE_NEAR))
      .multiplyScalar(0.2 + 0.8 * Math.min(1, look.venue))
      .lerp(this.wash, 0.14)
      .multiplyScalar((0.6 + 0.35 * s.beamLevel) * Math.min(1.3, 0.3 + 0.7 * look.haze));

    const frame = this.frame;
    for (let i = 0; i < this.beams.states.length; i++) {
      const b = this.beams.states[i];
      const group = this.beams.fixtures[i].group;
      const own = this.venue.beam?.(group, i, frame);
      let level = s.beamLevel;
      let pan = 0;
      let tilt = 0;
      let color = i % 3 === 0 ? this.accent : this.key;
      if (own) {
        ({ pan, tilt, level } = own);
        if (own.color) color = own.color === 'white' ? WHITE : own.color === 'accent' ? this.accent : this.key;
      } else {
        if (s.beamMode === 'sweep') {
          pan = Math.sin(t * 0.6 + i * 0.45) * 0.36;
          tilt = Math.sin(t * 0.45 + i) * 0.14;
        } else if (s.beamMode === 'fan') {
          pan = (i % 2 ? 1 : -1) * (0.1 + 0.22 * Math.sin(t * 1.0)) * (1 + this.pulse * 0.4);
          tilt = Math.cos(t * 0.8) * 0.08;
        } else if (s.beamMode === 'chase') {
          // A swell that travels along the row with the beat, not lamps switching on and off.
          level *= (this.beats + i) % 4 === 0 ? 1 : 0.12;
          pan = Math.sin(t * 0.4 + i) * 0.1;
        } else {
          tilt = Math.sin(t * 0.3 + i) * 0.04;
        }
        level *= (0.7 + 0.3 * this.pulse) * (i % 2 ? 1 : 0.55);
      }
      level *= look.beams;
      b.pan += (pan - b.pan) * ease(4);
      b.tilt += (tilt - b.tilt) * ease(4);
      b.level += (level - b.level) * ease(level > b.level ? 16 : 5);
      b.color.lerp(color, ease(3));
    }
  }

  // ------------------------------------------------------------------ effects
  private fireworks(which: 'all' | 'center' | 'sides') {
    // The flame jets go off with them: the middle ones, the outer ones, or the lot. (Not while they
    // are held burning through the finale: a new shot would start each flame again from its foot.)
    const jets = this.venue.flames?.length ?? 0;
    const [from, to] = this.venue.flameMiddle ?? [Math.floor(jets * 0.3), Math.ceil(jets * 0.7) - 1];
    const mid = (i: number) => i >= from && i <= to;
    if (!this.flames?.holding) this.fireJets((i) => which === 'all' || (which === 'center') === mid(i));
    const salvo = this.salvo++;
    this.venue.fireworks.forEach((f, index) => {
      const x = Math.abs(f.origin[0]);
      const side = f.side ?? x >= 40;
      if (which === 'center' && (f.side ?? x > 35)) return;
      if (which === 'sides' && !side) return;
      // Neighbouring launchers swap the show's two colours, so a salvo is never one flat colour.
      const odd = index % 2 === 1;
      this.pyro.launch(f, odd ? this.accent : this.key, odd ? this.key : this.accent, salvo + (index >> 1));
    });
  }

  /** Fires the flame jets `which` picks: each throws its embers and leaves its smoke. */
  private fireJets(which: (index: number) => boolean, size = 1) {
    if (!this.flames) return;
    this.flames.fire(this.show.state.time, which, size);
    this.venue.flames?.forEach(([x, y, z], i) => {
      if (which(i)) this.pyro.flame(x, y, z, size);
    });
  }

  private co2(strength: number) {
    const tint = TMP_C.copy(this.wash).lerp(WHITE, 0.85);
    for (const [x, y, z] of this.venue.co2) this.pyro.co2(x, y, z, strength, tint);
  }

  private adaptResolution(dt: number) {
    this.sinceResize += dt;
    if (!this.g.dynamicResolution || this.sinceResize < 1.5) return;
    const budget = this.g.fpsCap ? 1000 / this.g.fpsCap : 1000 / 60;
    let next = this.dynScale;
    if (this.frameAvg > budget * 1.15) next = Math.max(0.5, this.dynScale - 0.1);
    else if (this.frameAvg < budget * 1.02 && this.dynScale < 1) next = Math.min(1, this.dynScale + 0.05);
    if (next !== this.dynScale) {
      this.dynScale = next;
      this.sinceResize = 0;
      this.applySize();
    }
  }

  private buildComposer() {
    // The composer renders into its own buffer; give it MSAA so edges stay smooth with glow on.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.g.antialias ? 4 : 0 });
    const composer = new EffectComposer(this.renderer, target);
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (this.g.glow) {
      const [strength, radius, threshold] = this.venue.bloom ?? [0.2, 0.45, 1.0];
      composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), strength, radius, threshold));
    }
    composer.addPass(new OutputPass());
    this.composer = composer;
  }
}

/** The materials a post-processing pass draws with (its own fields, and arrays of them). */
function passMaterials(pass: object): THREE.Material[] {
  return Object.values(pass).flatMap((v: unknown) =>
    v instanceof THREE.Material ? [v] : Array.isArray(v) ? v.filter((m): m is THREE.Material => m instanceof THREE.Material) : [],
  );
}

/** The moon's light as it was made (the look dims it from this). */
const BASE_MOON = shared.uMoonCol.value.clone();
const TMP_C = new THREE.Color();
const TMP_V = new THREE.Vector3();
const WHITE = new THREE.Color(1, 1, 1);
const HAZE_NEAR: [number, number, number] = [0.03, 0.035, 0.15];
