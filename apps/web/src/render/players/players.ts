import * as THREE from 'three';
import type { Avatar, CharacterId } from '@soundwave/core/net/protocol';
import { COMMON, OUTPUT, shared } from '../aurora/shared';
import type { Vec3 } from '../stage/Director';
import { FLAT, INSTRUMENT, SKIN, figureHere, loadFigure, type Figure } from './figure';
import { DEFAULT_BAND, partOf } from './roster';

/**
 * The people who play: the band, or a Showdown's ring. They are drawn like a comic: every colour in
 * two tones, dots where one turns into the other, and an ink line round everything. A figure is one
 * mesh drawn twice, once filled and once a little fatter, inside out and black: what shows of the
 * second behind the first is the line.
 */
export interface Player {
  pos: Vec3;
  yaw: number;
  /** The part they play, as the venues name it (lead, vox, bass, drums). */
  part: string;
  character: CharacterId;
  /** Where in the loop they start, 0..1. */
  phase: number;
  /** How strongly the front spots are on them: 1 for the band, more for the one picked out. */
  spot: number;
  /** The player's own colours, where they chose any. */
  top?: string;
  bottom?: string;
  finish?: string;
  /** Struck: everything white for a moment. */
  flash?: boolean;
}

/** Most colours a figure has (build_players.py checks it). */
const SWATCHES = 48;

const SKINNING = /* glsl */ `
uniform sampler2D uAnim;
uniform vec2 uLoop;
uniform float uPhase;
uniform float uBeat;
uniform vec3 uMin;
uniform vec3 uSize;
attribute vec2 aNormal;
attribute vec4 aJoints;
attribute vec3 aWeights;

mat4 jointAt(float joint, int row) {
  int j = int(joint + 0.5) * 3;
  vec4 r0 = texelFetch(uAnim, ivec2(j, row), 0);
  vec4 r1 = texelFetch(uAnim, ivec2(j + 1, row), 0);
  vec4 r2 = texelFetch(uAnim, ivec2(j + 2, row), 0);
  return mat4(r0.x, r1.x, r2.x, 0.0, r0.y, r1.y, r2.y, 0.0, r0.z, r1.z, r2.z, 0.0, r0.w, r1.w, r2.w, 1.0);
}
/** The three joints of this vertex at this point of the loop, blended. */
mat4 posed() {
  float f = fract(uBeat / uLoop.y + uPhase) * uLoop.x;
  int a = int(f);
  int b = int(mod(float(a) + 1.0, uLoop.x));
  float k = fract(f);
  mat4 m = mat4(0.0);
  for (int i = 0; i < 3; i++) {
    float w = aWeights[i];
    if (w > 0.0) m += (jointAt(aJoints[i], a) * (1.0 - k) + jointAt(aJoints[i], b) * k) * w;
  }
  return m / max(1e-4, m[3][3]);
}
vec3 fromOcta(vec2 e) {
  vec3 v = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (v.z < 0.0) v.xy = (1.0 - abs(v.yx)) * vec2(v.x >= 0.0 ? 1.0 : -1.0, v.y >= 0.0 ? 1.0 : -1.0);
  return normalize(v);
}
`;

const FILL_VERTEX = /* glsl */ `
${SKINNING}
uniform vec3 uLit[${SWATCHES}];
uniform vec3 uShade[${SWATCHES}];
uniform float uKind[${SWATCHES}];
varying vec3 vWPos;
varying vec3 vWNorm;
flat varying vec3 vLit;
flat varying vec3 vShade;
flat varying float vKind;
void main() {
  mat4 m = modelMatrix * posed();
  vec4 w = m * vec4(uMin + position * uSize, 1.0);
  int c = int(aJoints.w + 0.5);
  vLit = uLit[c];
  vShade = uShade[c];
  vKind = uKind[c];
  vWPos = w.xyz;
  vWNorm = mat3(m) * fromOcta(aNormal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** What reaches a player from the show around them: the same all over, so the two tones stay two. */
const SHOW_LIGHT = /* glsl */ `
vec3 showLight(vec3 p, float spot) {
  vec3 d = uGlowPos - p;
  float near = 1.0 / (1.0 + dot(d, d) * uGlowFall);
  vec3 up = vec3(0.0, 1.0, 0.0);
  return spot * vec3(1.0, 0.95, 0.91) + (uWash * 0.12 + mix(uKey, vec3(1.0), 0.3) * 0.12 * uScreenLevel) * near
    + vec3(1.0, 0.52, 0.2) * uFire * near * 0.5 + roomLights(p, up) * 0.35 + beamPools(p, up) * 0.35;
}`;

const FILL_FRAGMENT = /* glsl */ `
${COMMON}
${SHOW_LIGHT}
uniform float uSpot;
uniform float uFlashing;
uniform float uHeight;
varying vec3 vWPos;
varying vec3 vWNorm;
flat varying vec3 vLit;
flat varying vec3 vShade;
flat varying float vKind;
void main() {
  vec3 n = normalize(vWNorm);
  vec3 v = normalize(cameraPosition - vWPos);
  float side = dot(n, normalize(vec3(0.34, 0.72, 0.62)));
  float dist = distance(cameraPosition, vWPos);
  // One tone or the other, and between them dots that grow until they close: as print does it.
  // Dots a few pixels wide would only flicker on someone far away: there the edge is plain.
  float close = smoothstep(16.0, 7.0, dist);
  float cell = max(4.0, uHeight / 190.0);
  vec2 q = mat2(0.7071, 0.7071, -0.7071, 0.7071) * gl_FragCoord.xy / cell;
  float d = length(fract(q) - 0.5);
  float aa = 0.9 / cell;
  float tone = smoothstep(0.02, 0.4, side);
  float dots = smoothstep(0.72 * tone - aa, 0.72 * tone + aa, d);
  float plain = 1.0 - smoothstep(0.16, 0.2, side);
  float shade = tone >= 1.0 ? 0.0 : tone <= 0.0 ? 1.0 : mix(plain, dots, close);
  if (vKind > ${FLAT - 0.5} && vKind < ${FLAT + 0.5}) shade = 0.0;
  vec3 base = mix(vLit, vShade, shade);
  // White stays white: past that it would glow, as only lamps do here.
  vec3 light = showLight(vWPos, uSpot);
  vec3 col = base * light * min(1.0, 0.94 / max(1e-3, max(base.r * light.r, max(base.g * light.g, base.b * light.b))));
  // The show's light catches the edge turned to the screen, in one hard stroke.
  float edge = 1.0 - max(0.0, dot(n, v));
  float back = dot(n, normalize(uGlowPos - vWPos));
  float rim = smoothstep(0.68, 0.72, edge) * smoothstep(0.1, 0.16, back) * (vKind > 1.5 && vKind < 2.5 ? 0.0 : 1.0);
  col = mix(col, min(vec3(0.98), col + mix(uKey, uAccent, 0.5) * 0.45), rim);
  // Paint and metal carry a hard glint.
  if (vKind > ${INSTRUMENT - 0.5}) {
    float g = max(0.0, dot(reflect(-v, n), normalize(vec3(0.25, 0.75, 0.6))));
    col = mix(col, vec3(0.97), 0.6 * smoothstep(0.955, 0.965, g));
  }
  col = mix(col, vec3(1.6), uFlashing);
  gl_FragColor = vec4(applyHaze(col, vWPos), 1.0);
  ${OUTPUT}
}`;

const INK_VERTEX = /* glsl */ `
${SKINNING}
uniform float uInk[${SWATCHES}];
uniform float uHeight;
attribute vec2 aOutward;
varying vec3 vWPos;
void main() {
  mat4 m = modelMatrix * posed();
  vec4 w = m * vec4(uMin + position * uSize, 1.0);
  float ink = uInk[int(aJoints.w + 0.5)];
  // As thick as the pen drew it, but never thinner than a pixel and a bit, or it would break up.
  float px = -(viewMatrix * w).z * 2.0 / (projectionMatrix[1][1] * uHeight);
  float t = ink > 0.0 ? clamp(px * 1.35, ink, ink * 3.5) : 0.0;
  w.xyz += normalize(mat3(m) * fromOcta(aOutward)) * t;
  vWPos = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  // Drawings on a face have no outline: their back is thrown away.
  if (ink <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const INK_FRAGMENT = /* glsl */ `
${COMMON}
uniform float uFlashing;
varying vec3 vWPos;
void main() {
  gl_FragColor = vec4(applyHaze(vec3(0.006, 0.004, 0.011), vWPos), 1.0);
  ${OUTPUT}
}`;

/** The dark tone of a colour, as the drawings mix it: shadows lean to violet, skin to red. */
function shadeOf(c: THREE.Color, kind: number, out: THREE.Color): THREE.Color {
  if (kind === FLAT) return out.copy(c);
  if (kind === INSTRUMENT) return out.setRGB(c.r * 0.5, c.g * 0.36, c.b * 0.62);
  const s = c.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  const lum = 0.3 * s.r + 0.59 * s.g + 0.11 * s.b;
  const k = kind === SKIN ? [0.86, 0.64, 0.62] : lum > 0.8 ? [0.72, 0.68, 0.9] : lum > 0.12 ? [0.58, 0.46, 0.7] : [0.45, 0.38, 0.5];
  return out.setRGB(s.r * k[0], s.g * k[1], s.b * k[2], THREE.SRGBColorSpace);
}

const lum = (c: THREE.Color) => 0.3 * c.r + 0.6 * c.g + 0.1 * c.b;

/** A figure's mesh and its loop on the graphics card, shared by everyone who wears it. */
interface Model {
  figure: Figure;
  geometry: THREE.BufferGeometry;
  anim: THREE.DataTexture;
  worn: number;
}

interface Drawn {
  root: THREE.Group;
  fill: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  ink: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  uniforms: ReturnType<typeof ownUniforms>;
  model?: Model;
  /** Seconds left of a change of colours, for whoever dyes them in (see restyle). */
  dyeing: number;
  goal: THREE.Color[];
  /** The figure they should have; another one stays on until it has come. */
  wants: string;
}

const NOWHERE = new THREE.BufferGeometry();

function ownUniforms(height: { value: number }) {
  return {
    uAnim: { value: null as THREE.Texture | null },
    uLoop: { value: new THREE.Vector2(1, 4) },
    uPhase: { value: 0 },
    uMin: { value: new THREE.Vector3() },
    uSize: { value: new THREE.Vector3(1, 1, 1) },
    uSpot: { value: 1 },
    uFlashing: { value: 0 },
    uHeight: height,
    uLit: { value: Array.from({ length: SWATCHES }, () => new THREE.Color()) },
    uShade: { value: Array.from({ length: SWATCHES }, () => new THREE.Color()) },
    uKind: { value: new Float32Array(SWATCHES) },
    uInk: { value: new Float32Array(SWATCHES) },
  };
}

export class Players {
  readonly group = new THREE.Group();
  private readonly drawn = new Map<Player, Drawn>();
  private readonly models = new Map<string, Model>();
  /** Height of the picture in pixels: the outline and the dots are measured in it. */
  private readonly height = { value: 720 };
  private disposed = false;
  /** Told whenever somebody stands there as a new figure. */
  onDressed?: (p: Player, figure: Figure) => void;

  get triangles(): number {
    let n = 0;
    for (const d of this.drawn.values()) n += (d.model?.figure.tris ?? 0) * 2;
    return n;
  }

  /** Tells the shaders how many pixels high the picture is. */
  setHeightPx(px: number) {
    this.height.value = Math.max(1, px);
  }

  add(people: Player[]) {
    for (const p of people) {
      const uniforms = ownUniforms(this.height);
      const make = (vertexShader: string, fragmentShader: string, side: THREE.Side) =>
        new THREE.Mesh(NOWHERE, new THREE.ShaderMaterial({ uniforms: { ...shared, ...uniforms }, vertexShader, fragmentShader, side }));
      const fill = make(FILL_VERTEX, FILL_FRAGMENT, THREE.FrontSide);
      const ink = make(INK_VERTEX, INK_FRAGMENT, THREE.BackSide);
      const root = new THREE.Group();
      root.visible = false;
      root.position.set(...p.pos);
      root.rotation.y = p.yaw;
      root.add(fill, ink);
      this.group.add(root);
      this.drawn.set(p, {
        root,
        fill,
        ink,
        uniforms,
        dyeing: 0,
        goal: Array.from({ length: SWATCHES }, () => new THREE.Color()),
        wants: '',
      });
      this.restyle(p);
    }
  }

  /**
   * Draws a player as they are now: their character, colours and light. New colours are there at
   * once, or dyed in over `fade` seconds by `dye`.
   */
  restyle(p: Player, fade = 0) {
    const d = this.drawn.get(p);
    if (!d) return;
    d.uniforms.uPhase.value = p.phase;
    d.uniforms.uSpot.value = p.spot;
    d.uniforms.uFlashing.value = p.flash ? 1 : 0;
    const part = partOf(p.part);
    const wants = `${p.character}-${part}`;
    if (wants === d.wants) {
      if (d.model) this.colour(p, d, d.model.figure, fade);
      return;
    }
    d.wants = wants;
    const here = figureHere(p.character, part);
    if (here) return this.dress(p, d, here);
    void loadFigure(p.character, part)
      // Someone this game does not have (a newer game's character): the band's own stands in.
      .catch(() => loadFigure(DEFAULT_BAND[part], part))
      .then((figure) => {
        if (!this.disposed && d.wants === wants) this.dress(p, d, figure);
      })
      .catch(() => {
        // Nothing to show: the place stays empty, or keeps who stood there, until it is asked for again.
        if (d.wants === wants) d.wants = '';
      });
  }

  private dress(p: Player, d: Drawn, figure: Figure) {
    const old = d.model;
    const model = this.modelOf(figure);
    model.worn++;
    d.model = model;
    if (old) this.release(old);
    d.fill.geometry = d.ink.geometry = model.geometry;
    const u = d.uniforms;
    u.uAnim.value = model.anim;
    u.uLoop.value.set(figure.frames, figure.beats);
    u.uMin.value.set(...figure.min);
    u.uSize.value.set(...figure.size);
    this.colour(p, d, figure);
    d.root.visible = true;
    this.onDressed?.(p, figure);
  }

  /** Moves colours on their way (see restyle) on by `dt` seconds. */
  dye(dt: number) {
    for (const d of this.drawn.values()) {
      if (d.dyeing <= 0 || !d.model) continue;
      const k = Math.min(1, dt / d.dyeing);
      d.dyeing -= dt;
      const { uLit, uShade } = d.uniforms;
      d.model.figure.palette.forEach(([, kind], i) => shadeOf(uLit.value[i].lerp(d.goal[i], k), kind, uShade.value[i]));
    }
  }

  private colour(p: Player, d: Drawn, figure: Figure, fade = 0) {
    const u = d.uniforms;
    const paint = lum(new THREE.Color(figure.finish)) || 1;
    d.dyeing = fade;
    figure.palette.forEach(([colour, kind, ink, slot], i) => {
      const lit = d.goal[i].set(colour);
      const own = slot && p[slot];
      if (own) {
        // An instrument's paint has darker and lighter pieces: they stay so in the new colour.
        const k = slot === 'finish' ? Math.min(1.6, Math.max(0.35, lum(lit) / paint)) : 1;
        lit.set(own).multiplyScalar(k);
      }
      if (!fade) shadeOf(u.uLit.value[i].copy(lit), kind, u.uShade.value[i]);
      u.uKind.value[i] = kind;
      u.uInk.value[i] = ink / 10000;
    });
  }

  private modelOf(figure: Figure): Model {
    const key = `${figure.id}-${figure.part}`;
    let model = this.models.get(key);
    if (model) return model;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(figure.position, 4, true));
    g.setAttribute('aNormal', new THREE.BufferAttribute(figure.normal, 4, true));
    g.setAttribute('aOutward', new THREE.BufferAttribute(figure.outward, 4, true));
    g.setAttribute('aJoints', new THREE.BufferAttribute(figure.joints4, 4));
    g.setAttribute('aWeights', new THREE.BufferAttribute(figure.weights, 4, true));
    g.setIndex(new THREE.BufferAttribute(figure.index, 1));
    // Where they may be at any point of the loop, for leaving them out while the camera looks elsewhere.
    const size = new THREE.Vector3(...figure.size);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...figure.min).addScaledVector(size, 0.5), size.length() / 2 + 0.25);
    const anim = new THREE.DataTexture(figure.anim, figure.joints * 3, figure.frames, THREE.RGBAFormat, THREE.HalfFloatType);
    anim.needsUpdate = true;
    model = { figure, geometry: g, anim, worn: 0 };
    this.models.set(key, model);
    return model;
  }

  private release(model: Model) {
    if (--model.worn > 0) return;
    model.geometry.dispose();
    model.anim.dispose();
    this.models.delete(`${model.figure.id}-${model.figure.part}`);
  }

  /** Stands a player at another height. */
  setHeight(p: Player, y: number) {
    const d = this.drawn.get(p);
    if (d) d.root.position.y = y;
  }

  /** Stands a player somewhere else, turned the way they were (shaken by a hit, say). */
  moveTo(p: Player, x: number, y: number, z: number) {
    this.drawn.get(p)?.root.position.set(x, y, z);
  }

  dispose() {
    this.disposed = true;
    for (const d of this.drawn.values()) {
      d.fill.material.dispose();
      d.ink.material.dispose();
    }
    for (const m of this.models.values()) {
      m.geometry.dispose();
      m.anim.dispose();
    }
    this.models.clear();
    this.drawn.clear();
  }
}

/** The colours and the character a player on a part wears; the band's own where they chose none. */
export function wornBy(avatar: Avatar | undefined, part: string): Pick<Player, 'character' | 'top' | 'bottom' | 'finish'> {
  return {
    character: avatar?.character ?? DEFAULT_BAND[partOf(part)],
    top: avatar?.top,
    bottom: avatar?.bottom,
    finish: avatar?.finish,
  };
}

/** The band on its marks: guitar and bass turned in toward the singer, `focus` (a band key) lit a little more. */
export function makeBand(marks: Record<string, Vec3>, focus?: string): Player[] {
  const turn: Record<string, number> = { lead: 0.42, bass: -0.42 };
  return ['lead', 'vox', 'bass', 'drums'].flatMap((part) => {
    const pos = marks[part];
    if (!pos) return [];
    return [{ pos, yaw: turn[part] ?? 0, phase: 0, spot: part === focus ? FOCUS : 1, part, ...wornBy(undefined, part) }];
  });
}
/** The front spots on the player picked out. */
export const FOCUS = 1.15;

/** Fetches everyone a stage opens with, so they stand there from its first frame. A missing one holds up nothing. */
export async function fetchPlayers(who: { part: string; avatar?: Avatar }[]): Promise<void> {
  await Promise.allSettled(who.map((w) => loadFigure(wornBy(w.avatar, w.part).character, partOf(w.part))));
}
