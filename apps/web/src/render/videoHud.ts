/**
 * Lays a replay's video together, and draws a HUD for it where the game's own cannot be pictured
 * (see video/hudFilm): in a video recorded or made on screen, and where the browser will not.
 * The drawn one follows that HUD's look: the song with its score and timeline at the top, the stars and
 * the note streak at the lower left, the multiplier on the deck, and the tag that says how each note went.
 */

export interface VideoHudFrame {
  /** Song time and length, seconds. */
  t: number;
  duration: number;
  title: string;
  /** "Lead, Expert". */
  part: string;
  /** The song's artwork, once it is read. */
  art: CanvasImageSource | null;
  score: number;
  /** The multiplier shown (overdrive doubles it). */
  multiplier: number;
  /** How far the streak is toward the next step, 0..1 (1 at the top step). */
  streakP: number;
  streak: number;
  overdriveActive: boolean;
  /** Stars earned (6: gold), and how far toward the next. */
  stars: number;
  starP: number;
  /** How the last note went, and how long ago, seconds. */
  feedback: { text: string; kind: string; age: number } | null;
  /** Where the highway stands, in the video's pixels: the middle of its strike line, its width. */
  deck: { x: number; y: number; width: number } | null;
}

import type { HudPiece } from '../video/protocol';
import type { GameSession } from '@soundwave/core/game/GameSession';
import { MAX_MULTIPLIER, multiplierFor, STREAK_PER_MULTIPLIER } from '@soundwave/core/game/scoring';

const FONT = '"Bai Jamjuree", system-ui, sans-serif';
/** The tag of how a note went: its colour and its ink, as in the game (.fb-tag in styles.css). */
const TAG: Record<string, [string, string]> = {
  perfect: ['#ffc94a', '#3a1500'],
  great: ['#7fe3ff', '#05283a'],
  good: ['#6b3ff2', '#ffffff'],
  miss: ['#d5304f', '#ffffff'],
  od: ['#bfe6ff', '#06203a'],
};
const PANEL = '#ffffff';
const DARK = '#0b0a0f';
const SOFT = '#514c5e';
const VIOLET = '#6b3ff2';
const LIT = '#7b4dff';
const GOLD = '#f2a51f';
const OD = '#2f7bff';

const clock = (s: number) => {
  const n = Math.max(0, Math.ceil(s));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
};

function font(ctx: CanvasRenderingContext2D, px: number, weight = 700) {
  ctx.font = `${weight} ${Math.round(px)}px ${FONT}`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** A five-pointed star centred on (x, y). */
function starPath(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Draws the HUD for one frame onto a canvas of `width` by `height` pixels. */
export function drawVideoHud(ctx: CanvasRenderingContext2D, width: number, height: number, f: VideoHudFrame) {
  const u = Math.min(width, height) / 1080;
  const portrait = height > width;
  ctx.save();
  ctx.textBaseline = 'alphabetic';

  // The song's bar: its artwork and name, the score in violet, the time left in black, and how far
  // through it is along its foot. Across the top of an upright video, at the top left of a wide one.
  const edge = 26 * u;
  const barH = 76 * u;
  const lineH = 7 * u;
  const artW = f.art ? barH : 0;
  const text = Math.round(f.score).toLocaleString();
  font(ctx, 40 * u);
  const scoreW = Math.max(186 * u, ctx.measureText(text).width + 42 * u);
  const leftW = 100 * u;
  const maxName = (portrait ? width - edge * 2 : 640 * u) - artW - scoreW - leftW - 42 * u;
  font(ctx, 22 * u);
  const title = fitText(ctx, f.title.toUpperCase(), maxName);
  let nameW = ctx.measureText(title).width;
  font(ctx, 17 * u, 600);
  const part = fitText(ctx, f.part, maxName);
  nameW = Math.max(nameW, ctx.measureText(part).width);
  if (portrait) nameW = maxName;
  const barW = artW + nameW + 42 * u + scoreW + leftW;
  ctx.save();
  roundRect(ctx, edge, edge, barW, barH + lineH, 19 * u);
  ctx.clip();
  // White only behind the name: under the rest it would show as a hairline round the corners.
  ctx.fillStyle = PANEL;
  ctx.fillRect(edge + artW, edge, barW - artW - scoreW - leftW, barH);
  if (f.art) ctx.drawImage(f.art, edge, edge, barH, barH);
  const nameX = edge + artW + 17 * u;
  font(ctx, 22 * u);
  ctx.fillStyle = DARK;
  ctx.fillText(title, nameX, edge + 34 * u);
  font(ctx, 17 * u, 600);
  ctx.fillStyle = SOFT;
  ctx.fillText(part, nameX, edge + 58 * u);
  const scoreX = edge + barW - leftW - scoreW;
  ctx.fillStyle = VIOLET;
  ctx.fillRect(scoreX, edge, scoreW, barH);
  font(ctx, 40 * u);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'right';
  ctx.fillText(text, scoreX + scoreW - 21 * u, edge + barH / 2 + 14 * u);
  ctx.fillStyle = DARK;
  ctx.fillRect(edge + barW - leftW, edge, leftW, barH);
  font(ctx, 22 * u);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(clock(f.duration - f.t), edge + barW - leftW / 2, edge + barH / 2 + 8 * u);
  ctx.textAlign = 'left';
  const played = barW * (f.duration > 0 ? Math.max(0, Math.min(1, f.t / f.duration)) : 0);
  ctx.fillStyle = '#bdb3dc';
  ctx.fillRect(edge + Math.max(0, played - 1), edge + barH, barW - Math.max(0, played - 1), lineH);
  ctx.fillStyle = '#4a22c4';
  ctx.fillRect(edge, edge + barH, played, lineH);
  ctx.restore();

  // The stars and the streak: a card at the lower left, or under the bar of an upright video, whose
  // foot is the deck's. Each star fills from the left; all of them turn gold beyond five.
  const cardW = 298 * u;
  const cardH = 140 * u;
  const cardY = portrait ? edge + barH + lineH + 14 * u : height - edge - cardH;
  roundRect(ctx, edge, cardY, cardW, cardH, 24 * u);
  ctx.fillStyle = PANEL;
  ctx.fill();
  const gold = f.stars >= 6;
  const cell = (cardW - 42 * u) / 5;
  for (let i = 0; i < 5; i++) {
    const cx = edge + 21 * u + cell * (i + 0.5);
    const cy = cardY + 46 * u;
    const rr = 25 * u;
    const lit = gold || i < f.stars ? 1 : i === f.stars ? f.starP : 0;
    starPath(ctx, cx, cy, rr);
    ctx.fillStyle = '#cfc6e2';
    ctx.fill();
    if (lit > 0) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = gold ? GOLD : LIT;
      ctx.fillRect(cx - rr, cy - rr, rr * 2 * lit, rr * 2);
      ctx.restore();
    }
  }
  font(ctx, 19 * u, 600);
  ctx.fillStyle = SOFT;
  ctx.fillText('Note streak', edge + 21 * u, cardY + cardH - 24 * u);
  font(ctx, 42 * u);
  ctx.fillStyle = DARK;
  ctx.textAlign = 'right';
  ctx.fillText(String(f.streak), edge + cardW - 21 * u, cardY + cardH - 21 * u);
  ctx.textAlign = 'left';

  if (f.deck) {
    const d = f.deck;
    // The multiplier on the deck's foot: a card that fills from below toward its next step, its
    // number in the ink that reads on each half (at the top step in overdrive it stays blue).
    const mw = 124 * u;
    const mh = 94 * u;
    const mx = d.x - mw / 2;
    const my = height - mh - 18 * u;
    const card = (paper: string, ink: string) => {
      roundRect(ctx, mx, my, mw, mh, 21 * u);
      ctx.fillStyle = paper;
      ctx.fill();
      ctx.fillStyle = ink;
      const digits = String(f.multiplier);
      font(ctx, 66 * u);
      const dw = ctx.measureText(digits).width;
      font(ctx, 33 * u);
      const left = d.x - (dw + 2 * u + ctx.measureText('x').width) / 2;
      ctx.textAlign = 'left';
      ctx.fillText('x', left + dw + 2 * u, my + 70 * u);
      font(ctx, 66 * u);
      ctx.fillText(digits, left, my + 70 * u);
    };
    if (f.overdriveActive) card(OD, '#ffffff');
    else card(PANEL, DARK);
    if (f.streakP > 0 && !(f.overdriveActive && f.streakP >= 1)) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(mx, my + mh * (1 - f.streakP), mw, mh * f.streakP);
      ctx.clip();
      if (f.overdriveActive) card('#ffffff', '#1c5fd6');
      else card('#6b3ff2', '#ffffff');
      ctx.restore();
    }

    // How the last note went: a tag beside the strike line.
    const fb = f.feedback;
    const life = 1.1;
    if (fb && fb.age < life) {
      const fade = fb.age < 0.08 ? fb.age / 0.08 : fb.age > life - 0.3 ? (life - fb.age) / 0.3 : 1;
      const pop = fb.age < 0.12 ? 1 + (0.12 - fb.age) * 1.6 : 1;
      const [fill, ink] = TAG[fb.kind] ?? TAG.good;
      ctx.globalAlpha = Math.max(0, Math.min(1, fade));
      font(ctx, 30 * u * pop);
      const tw = ctx.measureText(fb.text).width + 34 * u;
      const th = 46 * u * pop;
      const tx = Math.max(12 * u, d.x - d.width / 2 - tw - 18 * u);
      const ty = d.y - th / 2;
      ctx.save();
      ctx.translate(tx, ty);
      roundRect(ctx, 0, 0, tw, th, 8 * u);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.fillText(fb.text, tx + tw / 2, ty + th / 2 + 11 * u * pop);
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = 'left';
  }

  ctx.restore();
}

/** The game's name in a corner, quietly. */
function drawName(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const u = Math.min(width, height) / 1080;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  font(ctx, 22 * u);
  ctx.globalAlpha = 0.75;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'right';
  ctx.fillText('SOUNDWAVE', width - 28 * u, height > width ? height - 28 * u : 44 * u);
  ctx.globalAlpha = 1;
  ctx.restore();
}

/** What a video frame shows besides the pictures: the run as it stands, and where the deck is. */
export interface VideoFrameInfo {
  t: number;
  /** The frame clock (ms), for how long ago the last note's tag appeared. */
  now: number;
  duration: number;
  title: string;
  part: string;
  art: CanvasImageSource | null;
  session: GameSession;
  feedback: { text: string; kind: string; at: number } | null;
  deck: VideoHudFrame['deck'];
}

/** The HUD of a run at one moment, from its session. */
export function videoHudFrame(f: VideoFrameInfo): VideoHudFrame {
  const s = f.session;
  const top = multiplierFor(s.streak) >= MAX_MULTIPLIER;
  return {
    t: f.t,
    duration: f.duration,
    title: f.title,
    part: f.part,
    art: f.art,
    score: s.score,
    multiplier: s.multiplier,
    streakP: top ? 1 : (s.streak % STREAK_PER_MULTIPLIER) / STREAK_PER_MULTIPLIER,
    streak: s.streak,
    overdriveActive: s.overdriveActive,
    stars: s.progressStars,
    starP: s.nextStarProgress,
    feedback: f.feedback ? { text: f.feedback.text, kind: f.feedback.kind, age: (f.now - f.feedback.at) / 1000 } : null,
    deck: f.deck,
  };
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** The plain night behind the highway, top to bottom. */
const NIGHT: [string, string] = ['#1a0f4c', '#05030f'];

/**
 * The gradient behind the highway when the video has no 3D stage (the plain night, or the player's
 * own colours), painted once for its size: a gradient filled anew on every frame is slow where the
 * canvas is drawn without a graphics card.
 */
let night: { key: string; canvas: OffscreenCanvas | HTMLCanvasElement } | null = null;
function nightSky(width: number, height: number) {
  const [from, to] = NIGHT;
  const key = `${width}x${height}:${from}:${to}`;
  if (night?.key === key) return night.canvas;
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d') as Ctx2D;
  const fill = g.createLinearGradient(0, 0, 0, height);
  fill.addColorStop(0, from);
  fill.addColorStop(1, to);
  g.fillStyle = fill;
  g.fillRect(0, 0, width, height);
  night = { key, canvas };
  return canvas;
}

/**
 * Lays one frame of a replay's video onto `g`: the stage (or the player's own backdrop in its
 * place; without either, the plain night), the highway over it, and the HUD over both when `hud` is given.
 */
export function composeVideoFrame(
  g: Ctx2D,
  width: number,
  height: number,
  stage: CanvasImageSource | null,
  highway: CanvasImageSource,
  /** The game's own HUD, in pieces (see video/hudFilm), or where that cannot be had, what a drawn one shows. */
  hud: VideoHudFrame | HudPiece[] | null,
  /** How much of the highway shows (it leaves during an interlude). */
  highwayAlpha = 1,
) {
  g.drawImage(stage ?? nightSky(width, height), 0, 0, width, height);
  g.globalAlpha = highwayAlpha;
  g.drawImage(highway, 0, 0, width, height);
  g.globalAlpha = 1;
  if (!hud) return;
  if (Array.isArray(hud)) {
    for (const p of hud) g.drawImage(p.sheet, p.sx, p.sy, p.width, p.height, p.x, p.y, p.width, p.height);
  } else drawVideoHud(g as CanvasRenderingContext2D, width, height, hud);
  drawName(g as CanvasRenderingContext2D, width, height);
}
