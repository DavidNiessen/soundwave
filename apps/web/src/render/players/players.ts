import { detail, observeDetail, Wardrobe, type Enhanced } from './materials';
import * as THREE from 'three';
import { isContentId, STICKER_SPOTS, type AnyCharacter, type Avatar, type WornSticker } from '@soundwave/core/net/protocol';
import { COMMON, OUTPUT, shared } from '../aurora/shared';
import type { Vec3 } from '../stage/Director';
import { FLAT, INSTRUMENT, SKIN, figureHere, loadFigure, type Figure } from './figure';
import { DEFAULT_BAND, partOf } from './roster';
import { spotsOf } from './spots';
import { onPicture, pictureHere } from './stickers';
import { layFlat, surfaceOf, type Spot, type Surface } from './wrap';

/**
 * The people who play: the band, or a Showdown's ring. They are drawn like a comic: every colour in
 * two tones, dots where one turns into the other, and an ink line round everything. A figure is one
 * mesh drawn twice, once filled and once a little fatter, inside out and black: what shows of the
 * second behind the first is the line.
 *
 * A sticker they wear is a piece of the figure, not a picture laid over it: the surface round its
 * place is unrolled flat (wrap.ts) and the picture printed on those very triangles, which ride the
 * same joints. It bends with every curve, moves with the body, and takes the same shadows and dots
 * as the cloth or paint beneath.
 */
export interface Player {
  pos: Vec3;
  yaw: number;
  /** The part they play, as the venues name it (lead, vox, bass, drums). */
  part: string;
  character: AnyCharacter;
  /** Where in the loop they start, 0..1. */
  phase: number;
  /** How strongly the front spots are on them: 1 for the band, more for the one picked out. */
  spot: number;
  /** The player's own colours, where they chose any. */
  top?: string;
  bottom?: string;
  finish?: string;
  /** Stickers on them and their instrument. */
  stickers?: WornSticker[];
  /** The place for a sticker that is lit up, as the one being chosen. */
  mark?: number;
  /** Struck: everything white for a moment. */
  flash?: boolean;
}

/** How long a place stays empty for a character that is on its way from a server. */
const STAND_IN_MS = 700;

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
#ifdef STICKER
attribute vec2 aSheet;
varying vec2 vSheet;
#endif
#ifdef MAPPED
attribute vec4 aTangent;
uniform float uType[48];
varying vec2 vUV;
varying vec4 vTangent;
flat varying float vType;
#endif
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
  #ifdef MAPPED
  mat3 basis=mat3(m);
  float det=determinant(basis);
  if(abs(det)>1e-6) vWNorm=normalize(transpose(inverse(basis))*fromOcta(aNormal));
  vTangent=vec4(basis*aTangent.xyz,aTangent.w*(det<0.0?-1.0:1.0));
  vUV=uv;
  vType=uType[c];
  #endif
  #ifdef STICKER
  vSheet = aSheet;
  // Paper on cloth: a hair above it, so the two never fight over a pixel.
  w.xyz += normalize(vWNorm) * 0.0008;
  vWPos = w.xyz;
  #endif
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
#ifdef MAPPED
varying vec2 vUV;
varying vec4 vTangent;
flat varying float vType;
uniform sampler2D uBaseMap;
uniform sampler2D uNormalMap;
uniform sampler2D uSurfaceMap;
uniform bool uComic;

// GGX distribution with Schlick Fresnel and Smith visibility. The studio
// hemisphere supplies a small reflection even when the stage lamps are dark.
vec3 physical(vec3 albedo, vec3 n, vec3 t, vec3 v, vec3 light, vec4 surface) {
  vec3 l=normalize(vec3(0.34,0.72,0.62));
  vec3 h=normalize(v+l);
  float skin=vType==4.0?surface.a:0.0;
  float eye=vType==3.0?surface.a:0.0;
  float rough=clamp(mix(surface.r,0.16,eye),0.14,1.0);
  float metal=surface.g;
  float nv=max(dot(n,v),0.001), nl=max(dot(n,l),0.0), nh=max(dot(n,h),0.0);
  float a2=rough*rough*rough*rough;
  float q=nh*nh*(a2-1.0)+1.0;
  float distribution=a2/(3.141593*q*q);
  float k=(rough+1.0)*(rough+1.0)*0.125;
  float visibility=0.25/(mix(nv,1.0,k)*mix(nl,1.0,k));
  vec3 f0=mix(vec3(0.04-0.017*skin),albedo,metal);
  vec3 fresnel=mix(f0,vec3(1.0),pow(1.0-clamp(dot(v,h),0.0,1.0),5.0));
  vec3 spec=min(vec3(1.5),distribution*visibility*fresnel*nl);
  if(vType==2.0) spec+=vec3(0.07)*pow(max(0.0,1.0-dot(t,h)*dot(t,h)),28.0)*nl;
  vec3 diffuse=albedo*(1.0-metal)*(1.0-fresnel);
  vec3 wrap=skin*vec3(0.24,0.095,0.06)*max(0.0,1.0-abs(dot(n,l)));
  float sky=0.5+0.5*reflect(-v,n).y;
  vec3 ambient=mix(vec3(0.22,0.18,0.23),vec3(0.48,0.51,0.6),n.y*0.5+0.5);
  vec3 env=fresnel*(0.1+0.65*sky)*(1.0-rough*0.8);
  return light*(diffuse*(ambient*surface.b+0.76*nl+wrap)+spec+env*surface.b);
}
#endif
uniform float uSpot;
uniform float uFlashing;
uniform float uHeight;
varying vec3 vWPos;
varying vec3 vWNorm;
flat varying vec3 vLit;
flat varying vec3 vShade;
flat varying float vKind;
#ifdef STICKER
varying vec2 vSheet;
uniform sampler2D uPicture;
/** How the picture is turned and scaled onto the sheet, its finish, and 1 while it is marked as chosen. */
uniform vec4 uStuck;
/** 1 for a place with nothing on it, which is only marked. */
uniform float uBare;

/** The foil of a finish at this point: it plays with the way the surface faces, so a bent sticker shines in bends. */
vec3 foil(vec3 c, vec2 at, float finish, vec3 n, vec3 v) {
  if (finish < 0.5) return c;
  if (finish > 3.5) return min(vec3(1.0), c * 1.12);
  vec3 r = reflect(-v, n);
  float sweep = at.x * 0.55 - at.y * 0.35 + r.x * 1.5 + r.y * 0.7;
  if (finish > 2.5) {
    vec3 rainbow = clamp(abs(fract(sweep * 0.9 + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
    rainbow = mix(vec3(0.5), rainbow, 0.85);
    vec3 over = mix(2.0 * c * rainbow, 1.0 - 2.0 * (1.0 - c) * (1.0 - rainbow), step(0.5, c));
    c = mix(c, over, 0.75);
  }
  float band = abs(fract(sweep * 0.8 + 0.5) - 0.5);
  return mix(c, vec3(1.0), 0.75 * smoothstep(0.075, 0.055, band) + 0.35 * smoothstep(0.02, 0.0, abs(band - 0.115)));
}
/** The most of the picture found this far round a point: past a sticker's edge, how near the edge is. */
float reach(vec2 uv, float r) {
  float a = 0.0;
  for (int i = 0; i < 12; i++) {
    float t = float(i) * 0.5236;
    a = max(a, textureLod(uPicture, uv + r * vec2(cos(t), sin(t)), 1.0).a);
  }
  return a;
}
#endif

void main() {
  vec3 n = normalize(vWNorm);
  vec3 v = normalize(cameraPosition - vWPos);
  vec3 lit = vLit;
  vec3 dark = vShade;
  #ifdef STICKER
  vec2 at = mat2(uStuck.x, uStuck.y, -uStuck.y, uStuck.x) * vSheet;
  vec2 uv = vec2(at.x + 0.5, 0.5 - at.y);
  vec4 c = texture2D(uPicture, uv);
  float round = length(at) * 2.0;
  float sure = fwidth(round);
  float there = c.a;
  if (uBare > 0.5) {
    // A dashed ring on the surface itself.
    there = smoothstep(0.1 + sure, 0.1 - sure, abs(round - 0.8)) * smoothstep(-0.2, 0.0, sin(atan(at.y, at.x) * 10.0));
    lit = vec3(1.0);
    dark = vec3(0.9);
    // Edged in ink, or it would be lost on white cloth.
    float edged = smoothstep(0.16 + sure, 0.16 - sure, abs(round - 0.8)) * smoothstep(-0.55, -0.35, sin(atan(at.y, at.x) * 10.0));
    lit = mix(vec3(0.01), lit, there);
    dark = mix(vec3(0.01), dark, there);
    there = max(there, edged);
  } else {
    lit = foil(c.rgb / max(c.a, 1e-3), at, uStuck.z, n, v);
    dark = lit * (uStuck.z > 3.5 ? vec3(0.8, 0.95, 0.75) : vec3(0.6, 0.5, 0.7));
    if (uStuck.w > 0.5) {
      // The one being chosen has a line round it in its own shape.
      float gap = smoothstep(0.3, 0.7, reach(uv, 0.035));
      vec3 line = mix(vec3(1.0), vec3(0.01), gap);
      lit = mix(line, lit, c.a);
      dark = mix(line, dark, c.a);
      there = max(there, smoothstep(0.3, 0.7, reach(uv, 0.085)));
    } else {
      // An ink line round it, as round everything in this drawing.
      float ink = max(there, smoothstep(0.3, 0.7, reach(uv, 0.016)));
      lit = mix(vec3(0.01), lit, there);
      dark = mix(vec3(0.01), dark, there);
      there = ink;
    }
  }
  if (there < 0.004) discard;
  #endif
  #ifdef MAPPED
  vec4 pigment=texture2D(uBaseMap,vUV);
  vec4 surface=texture2D(uSurfaceMap,vUV);
  vec2 xy=texture2D(uNormalMap,vUV).rg*2.0-1.0;
  vec3 tangentDir=vTangent.xyz-n*dot(n,vTangent.xyz);
  if(dot(tangentDir,tangentDir)<1e-7) tangentDir=cross(n,abs(n.y)<0.9?vec3(0,1,0):vec3(1,0,0));
  vec3 t=normalize(tangentDir);
  vec3 b=cross(n,t)*sign(vTangent.w);
  n=normalize(mat3(t,b,n)*vec3(xy,sqrt(max(0.0,1.0-dot(xy,xy)))));
  lit=pigment.rgb*mix(vec3(1.0),vLit,pigment.a);
  dark=pigment.rgb*mix(vec3(0.48,0.38,0.55),vShade,pigment.a);
  #endif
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
  vec3 base = mix(lit, dark, shade);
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
  #ifdef MAPPED
  vec3 smoothColour=physical(lit,n,t,v,light,surface);
  if(uComic){
    smoothColour*=mix(vec3(1.0),clamp(dark/max(lit,vec3(0.001)),0.18,1.0),shade*0.85);
    smoothColour+=mix(uKey,uAccent,0.5)*rim*0.45;
  }
  col=vKind==2.0?lit:smoothColour;
  #endif
  col = mix(col, vec3(1.6), uFlashing);
  #ifdef STICKER
  gl_FragColor = vec4(applyHaze(col, vWPos), there);
  #else
  gl_FragColor = vec4(applyHaze(col, vWPos), 1.0);
  #endif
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
  enhanced?: Enhanced;
  loading?: Promise<void>;
  generation?: number;
  /** Its surface, once a sticker is on it, and the pieces of it that are stickers, by place. */
  surface?: Surface;
  sheets: Map<number, THREE.BufferGeometry>;
}

interface Stuck {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  uniforms: ReturnType<typeof stickerUniforms>;
}

interface Drawn {
  root: THREE.Group;
  fill: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  ink: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  uniforms: ReturnType<typeof ownUniforms>;
  /** The stickers on them, by place. */
  stickers: Map<number, Stuck>;
  model?: Model;
  /** Seconds left of a change of colours, for whoever dyes them in (see restyle). */
  dyeing: number;
  goal: THREE.Color[];
  /** The figure they should have; another one stays on until it has come. */
  wants: string;
}

const NOWHERE = new THREE.BufferGeometry();
/** Stands where no sticker is. */
const NO_PICTURE = new THREE.DataTexture(new Uint8Array(4), 1, 1);
NO_PICTURE.needsUpdate = true;
/** The picture's sheet is 216 wide with the sticker's edge 100 from the middle (ui/Sticker.tsx). */
const PICTURE = 2.16;

function ownUniforms(height: { value: number }) {
  return {
    uType: { value: new Float32Array(SWATCHES) },
    uComic: { value: false },
    uBaseMap: { value: null as THREE.Texture | null },
    uNormalMap: { value: null as THREE.Texture | null },
    uSurfaceMap: { value: null as THREE.Texture | null },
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

const stickerUniforms = () => ({
  uPicture: { value: NO_PICTURE as THREE.Texture },
  uStuck: { value: new THREE.Vector4() },
  uBare: { value: 0 },
});

export class Players {
  readonly group = new THREE.Group();
  private readonly drawn = new Map<Player, Drawn>();
  private readonly models = new Map<string, Model>();
  /** Height of the picture in pixels: the outline and the dots are measured in it. */
  private readonly height = { value: 720 };
  /** Stickers' pictures on the graphics card. */
  private readonly textures = new Map<ImageBitmap, THREE.Texture>();
  private disposed = false;
  private readonly wardrobe = new Wardrobe();
  private autoReady = false;
  private frames: number[] = [];
  private readonly stopDetail = observeDetail(() => {
    this.autoReady = false;
    this.frames = [];
    for (const m of this.models.values()) this.updateDetail(m);
  });

  // Only live stages sample headroom. A slow window latches Classic for this stage.
  sample(dt: number) {
    if (detail.quality !== 'auto' || this.frames.length >= 120) return;
    this.frames.push(dt);
    if (this.frames.length !== 120) return;
    const fast = this.frames.sort((a, b) => a - b)[113] <= 0.0167;
    if (fast) this.frames = [];
    if (fast === this.autoReady) return;
    this.autoReady = fast;
    for (const m of this.models.values()) this.updateDetail(m);
  }

  private updateDetail(m: Model) {
    const enable = detail.quality === 'high' || (detail.quality === 'auto' && this.autoReady);
    if (!enable) {
      m.generation = (m.generation ?? 0) + 1;
      m.loading = undefined;
      m.enhanced?.release();
      m.enhanced = undefined;
    } else if (!m.loading && !m.enhanced) {
      const generation = m.generation;
      const active = () => !this.disposed && m.worn > 0 && generation === m.generation;
      m.loading = this.wardrobe
        .load(m.figure, m.geometry, active)
        .then((result) => {
          if (!active()) {
            result?.release();
            return;
          }
          m.enhanced = result;
          for (const d of this.drawn.values()) if (d.model === m) this.applyDetail(d, m);
        })
        .catch(() => {
          /* The playable figure is already on stage. */
        });
    }
    for (const d of this.drawn.values()) if (d.model === m) this.applyDetail(d, m);
  }

  private applyDetail(d: Drawn, m: Model) {
    const e = m.enhanced,
      u = d.uniforms;
    const material = d.fill.material;
    if (Boolean(material.defines.MAPPED) !== Boolean(e)) {
      material.defines = e ? { MAPPED: 1 } : {};
      material.needsUpdate = true;
    }
    d.fill.geometry = e?.geometry ?? m.geometry;
    d.ink.visible = !e || detail.shading;
    u.uComic.value = detail.shading;
    u.uBaseMap.value = e?.atlas.textures[0] ?? null;
    u.uNormalMap.value = e?.atlas.textures[1] ?? null;
    u.uSurfaceMap.value = e?.atlas.textures[2] ?? null;
    if (e) u.uType.value.set(e.types);
  }

  async materialsReady() {
    await Promise.all([...this.models.values()].map((m) => m.loading));
    return [...this.models.values()].every((m) => m.enhanced);
  }
  /** Pictures that were still being drawn go on as they come. */
  private readonly unlisten = onPicture(() => {
    for (const [p, d] of this.drawn) if (p.stickers?.length) this.stick(p, d);
  });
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
        stickers: new Map(),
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
      if (d.model) {
        this.colour(p, d, d.model.figure, fade);
        this.stick(p, d);
      }
      return;
    }
    d.wants = wants;
    const here = figureHere(p.character, part);
    if (here) return this.dress(p, d, here);
    // A server's character may take a while to come: until then the band's own stands on an empty place.
    if (isContentId(p.character) && !d.model)
      setTimeout(() => {
        const waits = () => !this.disposed && d.wants === wants && !d.model;
        if (waits())
          loadFigure(DEFAULT_BAND[part], part).then(
            (figure) => waits() && this.dress(p, d, figure),
            () => {},
          );
      }, STAND_IN_MS);
    void loadFigure(p.character, part)
      // Someone this game does not have (a newer game's character, or a server's that is gone): the band's own stands in.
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
    this.stick(p, d);
    this.updateDetail(model);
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

  /** Puts a player's stickers on, those whose pictures are here, and marks the place being chosen. */
  private stick(p: Player, d: Drawn) {
    const model = d.model;
    if (!model) return;
    const spots = spotsOf(model.figure);
    for (const { mesh } of d.stickers.values()) mesh.visible = false;
    const put = (i: number, s?: WornSticker) => {
      const spot = spots[i];
      const picture = s && pictureHere(s);
      const marked = p.mark === i;
      if (!spot || !(picture || marked)) return;
      const { mesh, uniforms: u } = this.stickerOf(d, i);
      mesh.geometry = this.sheetOf(model, i, spot);
      mesh.visible = true;
      const turn = ((s?.turn ?? 0) * Math.PI) / 180;
      const k = 1 / (spot[4] * PICTURE);
      u.uStuck.value.set(Math.cos(turn) * k, Math.sin(turn) * k, s?.finish ?? 0, marked ? 1 : 0);
      u.uPicture.value = picture ? this.textureOf(picture) : NO_PICTURE;
      u.uBare.value = picture ? 0 : 1;
    };
    for (let i = 0; i < STICKER_SPOTS; i++)
      put(
        i,
        p.stickers?.find((s) => s.spot === i),
      );
  }

  private stickerOf(d: Drawn, spot: number): Stuck {
    let stuck = d.stickers.get(spot);
    if (!stuck) {
      const uniforms = stickerUniforms();
      const material = new THREE.ShaderMaterial({
        uniforms: { ...shared, ...d.uniforms, ...uniforms },
        vertexShader: FILL_VERTEX,
        fragmentShader: FILL_FRAGMENT,
        defines: { STICKER: 1 },
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      });
      stuck = { mesh: new THREE.Mesh(NOWHERE, material), uniforms };
      d.stickers.set(spot, stuck);
      d.root.add(stuck.mesh);
    }
    return stuck;
  }

  /** The piece of a figure's surface round one of its places, cut out and with its places on the flat sheet. */
  private sheetOf(model: Model, i: number, spot: Spot): THREE.BufferGeometry {
    let g = model.sheets.get(i);
    if (g) return g;
    model.surface ??= surfaceOf(model.figure);
    const { place } = model.surface;
    // A turned one's corners, and the line round it, reach past its half size.
    const { sheet, tris } = layFlat(model.surface, spot, spot[4] * 1.5);
    const from = tris.flatMap((t) => [...model.figure.index.subarray(t * 3, t * 3 + 3)]);
    const used = [...new Set(from)];
    const at = new Map(used.map((v, n) => [v, n]));
    g = new THREE.BufferGeometry();
    for (const name of ['position', 'aNormal', 'aJoints', 'aWeights']) {
      const whole = model.geometry.getAttribute(name) as THREE.BufferAttribute;
      const Kind = whole.array.constructor as new (n: number) => typeof whole.array;
      const some = new Kind(used.length * 4);
      used.forEach((v, n) => some.set(whole.array.subarray(v * 4, v * 4 + 4) as never, n * 4));
      g.setAttribute(name, new THREE.BufferAttribute(some, 4, whole.normalized));
    }
    const flat = new Float32Array(used.length * 2);
    used.forEach((v, n) => flat.set(sheet.subarray(place[v] * 2, place[v] * 2 + 2), n * 2));
    g.setAttribute('aSheet', new THREE.BufferAttribute(flat, 2));
    g.setIndex(from.map((v) => at.get(v)!));
    g.boundingSphere = model.geometry.boundingSphere;
    model.sheets.set(i, g);
    return g;
  }

  private textureOf(picture: ImageBitmap): THREE.Texture {
    let t = this.textures.get(picture);
    if (!t) {
      t = new THREE.Texture(picture);
      t.flipY = false;
      t.colorSpace = THREE.SRGBColorSpace;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = 4;
      t.needsUpdate = true;
      this.textures.set(picture, t);
    }
    return t;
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
    model = { figure, geometry: g, anim, worn: 0, sheets: new Map() };
    this.models.set(key, model);
    return model;
  }

  private release(model: Model) {
    if (--model.worn > 0) return;
    model.enhanced?.release();
    model.geometry.dispose();
    model.anim.dispose();
    for (const g of model.sheets.values()) g.dispose();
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
    this.stopDetail();
    this.unlisten();
    for (const t of this.textures.values()) t.dispose();
    this.textures.clear();
    for (const d of this.drawn.values()) {
      d.fill.material.dispose();
      d.ink.material.dispose();
      for (const { mesh } of d.stickers.values()) mesh.material.dispose();
    }
    for (const m of this.models.values()) {
      m.enhanced?.release();
      m.geometry.dispose();
      m.anim.dispose();
      for (const g of m.sheets.values()) g.dispose();
    }
    this.models.clear();
    this.drawn.clear();
  }
}

/** The colours and the character a player on a part wears; the band's own where they chose none. */
export function wornBy(avatar: Avatar | undefined, part: string): Pick<Player, 'character' | 'top' | 'bottom' | 'finish' | 'stickers'> {
  return {
    character: avatar?.custom ?? avatar?.character ?? DEFAULT_BAND[partOf(part)],
    top: avatar?.top,
    bottom: avatar?.bottom,
    finish: avatar?.finish,
    stickers: avatar?.stickers?.[partOf(part)],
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
  await Promise.allSettled(
    who.map((w) => {
      const { character } = wornBy(w.avatar, w.part);
      const figure = loadFigure(character, partOf(w.part));
      // The stage does not wait long for a server: whoever is still on the way comes on later.
      return isContentId(character) ? Promise.race([figure, new Promise((r) => setTimeout(r, STAND_IN_MS * 2))]) : figure;
    }),
  );
}
