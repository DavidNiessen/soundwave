import * as THREE from 'three';
import type { Part } from '@soundwave/core/chart/types';
import type { Avatar, CharacterId } from '@soundwave/core/net/protocol';
import { shared } from '../aurora/shared';
import { loadFigure, type Figure } from './figure';
import { Players, wornBy, type Player } from './players';
import { keyOf } from './roster';
import { spotsOf } from './spots';
import { stickerPicture } from './stickers';

/** Someone in a picture: who, at which part, and where they stand, metres right of and behind the middle. */
export interface Sitter {
  part: Part;
  look?: Avatar | null;
  x?: number;
  back?: number;
}

/** The menus' picture of each part, in pixels: its size, and how high and wide the figure may be in it. */
const FRAME: Record<Part, { w: number; h: number; high: number; wide: number; cut: number }> = {
  lead: { w: 1200, h: 1300, high: 1130, wide: 930, cut: 0.27 },
  bass: { w: 1200, h: 1300, high: 1100, wide: 980, cut: 0.27 },
  vocals: { w: 1200, h: 1300, high: 1010, wide: 1000, cut: 0.27 },
  drums: { w: 1500, h: 1200, high: 960, wide: 1360, cut: 0.2 },
};
export interface Frame {
  w: number;
  h: number;
  /** Pixels per metre, and the point (metres) at the middle of the picture's foot. */
  scale: number;
  x: number;
  y: number;
}

/** How the menus frame one player: cut off above the knee, standing on the picture's foot. */
export function frameFor(figure: Figure): Frame {
  const f = FRAME[figure.part];
  const [w, h] = figure.size;
  const scale = Math.min(f.high / (h * (1 - f.cut)), f.wide / w);
  return { w: f.w, h: f.h, scale, x: figure.min[0] + w / 2, y: figure.min[1] + h * f.cut };
}

/** In place of a sticker's place: the drummer's leg beside the kit, where none goes. */
export const DRUMMER_LEG = -1;

/** A square close-up of one place for a sticker, with enough round it to see what it is on. */
export function closeFrame(figure: Figure, spot: number): Frame {
  const at = spot === DRUMMER_LEG ? [0, 0.34, 0.47, 0, 0.09] : spotsOf(figure.id as CharacterId, figure.part)[spot];
  if (!at) throw new Error('no such place');
  const [, x, y, , half] = at;
  const seen = Math.max(0.42, half * 6.5);
  return { w: 192, h: 192, scale: 192 / seen, x, y: y - seen / 2 };
}

/** The band as the menus show it by itself: who is in each picture, and how it is framed. */
export const PORTRAITS: Record<Part | 'duo' | 'band', { sitters: Sitter[]; beats: number }> = {
  lead: { sitters: [{ part: 'lead' }], beats: 4 },
  bass: { sitters: [{ part: 'bass' }], beats: 4 },
  vocals: { sitters: [{ part: 'vocals' }], beats: 8 },
  drums: { sitters: [{ part: 'drums' }], beats: 4 },
  duo: { sitters: [{ part: 'lead' }, { part: 'vocals', x: 0.58, back: -0.55 }], beats: 8 },
  band: {
    sitters: [
      { part: 'lead', x: -1.06 },
      { part: 'bass', x: 1.14, back: -0.1 },
      { part: 'vocals', x: -0.39, back: -0.25 },
      { part: 'drums', x: 0.43, back: 1.9 },
    ],
    beats: 8,
  },
};

/** The frame of one of those pictures, from its figures in the order of its sitters. */
export function portraitFrame(name: keyof typeof PORTRAITS, figures: Figure[]): Frame {
  if (name !== 'duo' && name !== 'band') return frameFor(figures[0]);
  const at = PORTRAITS[name].sitters.map((s, i) => {
    const x = (s.x ?? 0) + figures[i].min[0];
    return { left: x, right: x + figures[i].size[0], top: figures[i].min[1] + figures[i].size[1] };
  });
  const left = Math.min(...at.map((a) => a.left));
  const wide = Math.max(...at.map((a) => a.right)) - left;
  const top = Math.max(...at.map((a) => a.top));
  const cut = top * 0.27;
  if (name === 'duo') return { w: 1200, h: 1300, scale: Math.min(1050 / (top - cut), 1090 / wide), x: left + wide / 2, y: cut };
  // The band stands to the right in its picture: words go on the left.
  const scale = Math.min(950 / (top - cut), 1566 / wide);
  return { w: 1900, h: 1000, scale, x: left + (950 - 270) / scale, y: cut };
}

const DISTANCE = 9;

/**
 * Takes pictures of the players for the menus, on nothing: the figures the stage has, by the same
 * shader, seen from straight ahead.
 */
export class Studio {
  readonly canvas = document.createElement('canvas');
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(20, 1, 0.5, 30);

  constructor() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(1);
  }

  /** Gathers the sitters; draw them with the function it gives, at any beat, then `done` with them. */
  async seat(sitters: Sitter[]) {
    const figures = await Promise.all(sitters.map((s) => loadFigure(wornBy(s.look ?? undefined, keyOf(s.part)).character, s.part)));
    await Promise.all(sitters.flatMap((s) => (s.look?.stickers?.[s.part] ?? []).map(stickerPicture)));
    const players = new Players();
    const scene = new THREE.Scene();
    scene.add(players.group);
    players.add(
      sitters.map((s): Player => ({
        pos: [s.x ?? 0, 0, -(s.back ?? 0)],
        yaw: 0,
        phase: 0,
        spot: 1,
        part: keyOf(s.part),
        ...wornBy(s.look ?? undefined, keyOf(s.part)),
      })),
    );
    return {
      figures,
      draw: (frame: Frame, beat: number, width = frame.w) => {
        const height = Math.round((width * frame.h) / frame.w);
        this.renderer.setSize(width, height, false);
        players.setHeightPx(height);
        const tall = frame.h / frame.scale;
        this.camera.aspect = frame.w / frame.h;
        this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tall / 2 / DISTANCE));
        this.camera.position.set(frame.x, frame.y + tall / 2, DISTANCE);
        this.camera.lookAt(frame.x, frame.y + tall / 2, 0);
        this.camera.updateProjectionMatrix();
        // The stage may draw on this page too: its light and clock are put back right after.
        const kept = [shared.uBeat, shared.uFlash, shared.uFire, shared.uScreenLevel].map((u) => [u, u.value] as const);
        const wash = shared.uWash.value.clone();
        shared.uBeat.value = beat;
        shared.uFlash.value = shared.uFire.value = shared.uScreenLevel.value = 0;
        shared.uWash.value.setRGB(0, 0, 0);
        this.renderer.render(scene, this.camera);
        for (const [u, v] of kept) u.value = v;
        shared.uWash.value.copy(wash);
      },
      done: () => players.dispose(),
    };
  }

  dispose() {
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
