/**
 * Draws a chart for editing: the lanes seen from above, running up the screen as they do in a
 * song, with later notes higher. One line across the lanes is "now": the edit position and the
 * playhead. The chart moves past it; the line stays where it is.
 *
 * Left of the lanes stand the bar numbers and the song's waveform; right of them, when the song has
 * been analyzed, a guide to what the game heard in this part. Pure canvas: the controller decides
 * what is shown and handles all input.
 */
import { laneHex, PHRASE_KIND, tileColour, type LaneLook, type TileBand } from '../render/tilePalette';
import type { ChartDoc, DocNote } from './doc';
import type { EditorGrid, Snap } from './grid';
import type { Peaks } from './peaks';

/** The lanes' colours and shapes, as the player has them (see `setLook`). */
let LANE_HEX = laneHex('standard');
let colours: LaneLook['colours'] = 'standard';
let shapes = false;

const INK = '#ffffff';
const LIT = '#ffffff';
const FOCUS = '#b9a3ff';
const ACT = '#ab90ff';
const FONT = "'Bai Jamjuree', system-ui, sans-serif";

/** A mark in the guide strip: something the game heard in this part. */
export interface GuideMark {
  pos: number;
  len: number;
  /** Across the strip, 0..1 (pitch from low to high, or the drum: kick, snare, hi-hat). */
  x: number;
  /** 0..1 */
  strength: number;
}

export interface Scene {
  grid: EditorGrid;
  doc: ChartDoc;
  /** The position on the now line, in beats. */
  viewPos: number;
  pxPerBeat: number;
  snap: Snap;
  /** The lane the cursor is in, shown as the focus ring on the now line (keyboard and controller). */
  lane: number | null;
  selection: ReadonlySet<number>;
  /** A marked stretch, in beats. */
  range: [number, number] | null;
  /** A note that would be set down here (under the mouse). */
  ghost: { pos: number; lane: number } | null;
  marquee: { x0: number; y0: number; x1: number; y1: number } | null;
  playing: boolean;
  recording: boolean;
  /** Per lane: when it was last struck (performance.now), for the flash on the now line. */
  struck: number[];
  /** Per lane: the note being held while recording. */
  held: (number | null)[];
  peaks?: Peaks;
  guide?: GuideMark[];
  /** Where sounds start in the song, in beats, in order. */
  sounds?: readonly number[];
  /** The stretch playback goes round, when looping is on. */
  loop: [number, number] | null;
  /** Larger hit areas and no hover. */
  touch: boolean;
}

export interface Hit {
  zone: 'deck' | 'side' | 'out';
  lane: number;
  /** Position under the pointer, in beats (not snapped). */
  pos: number;
  /** The note whose head is under the pointer. */
  note?: DocNote;
}

interface Layout {
  w: number;
  h: number;
  /** Root font size in px: every size here scales with the interface. */
  u: number;
  labelX: number;
  labelW: number;
  waveX: number;
  waveW: number;
  deckX: number;
  deckW: number;
  laneW: number;
  guideX: number;
  guideW: number;
  nowY: number;
  noteH: number;
  noteW: number;
}

const mix = (hex: string, with_: string, k: number) => {
  const a = parseInt(hex.slice(1), 16);
  const b = parseInt(with_.slice(1), 16);
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k);
  return `rgb(${ch(16)} ${ch(8)} ${ch(0)})`;
};
const lowOf = (hex: string[]) => hex.map((c) => mix(c, '#1b1433', 0.27));
const rimOf = (hex: string[]) => hex.map((c) => mix(c, '#ffffff', 0.55));
let LANE_LOW = lowOf(LANE_HEX);
let LANE_RIM = rimOf(LANE_HEX);

/** A colour of the highway's tiles (see tilePalette), as red, green and blue 0..255. */
type Rgb = [number, number, number];
const tile = (n: DocNote, b: TileBand): Rgb => {
  const c = tileColour(n.phrase >= 0 ? PHRASE_KIND : n.lane, b, colours);
  return [(c >> 16) & 255, (c >> 8) & 255, c & 255];
};
const blend = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const scale = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];
const css = (a: Rgb, alpha = 1) => `rgb(${a.map((v) => Math.round(Math.min(255, Math.max(0, v)))).join(' ')} / ${alpha})`;
const WHITE: Rgb = [255, 255, 255];

export class EditorView {
  /** The lanes' colours and shapes. One editor is open at a time, so they are kept once for all it draws. */
  setLook(look: LaneLook) {
    colours = look.colours;
    shapes = look.shapes;
    LANE_HEX = laneHex(colours);
    LANE_LOW = lowOf(LANE_HEX);
    LANE_RIM = rimOf(LANE_HEX);
  }

  private readonly g: CanvasRenderingContext2D;
  private lay: Layout = {
    w: 0,
    h: 0,
    u: 16,
    labelX: 0,
    labelW: 0,
    waveX: 0,
    waveW: 0,
    deckX: 0,
    deckW: 0,
    laneW: 0,
    guideX: 0,
    guideW: 0,
    nowY: 0,
    noteH: 0,
    noteW: 0,
  };
  private lanes = 5;
  private hasGuide = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!;
  }

  /** Fits the canvas to its box. Call when the box, the lane count or the guide changes. */
  resize(lanes = this.lanes, guide = this.hasGuide) {
    this.lanes = lanes;
    this.hasGuide = guide;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const u = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const narrow = w < u * 30;
    const wide = w > u * 46;
    const labelW = u * (narrow ? 1.7 : 2.2);
    const waveW = u * (narrow ? 2 : wide ? 4.4 : 3.2);
    const guideW = guide ? u * (narrow ? 1.9 : wide ? 4.4 : 3.2) : 0;
    const gap = u * 0.45;
    const room = w - labelW - waveW - guideW - gap * (guide ? 2 : 1) - 4;
    const laneW = Math.max(u * 1.6, Math.min(u * 11, room / lanes));
    const deckW = laneW * lanes;
    const total = labelW + waveW + gap + deckW + (guide ? gap + guideW : 0);
    const x0 = Math.max(2, (w - total) / 2);
    const noteH = Math.max(13, Math.min(u * 1.5, laneW * 0.34));
    this.lay = {
      w,
      h,
      u,
      labelX: x0,
      labelW,
      waveX: x0 + labelW,
      waveW,
      deckX: x0 + labelW + waveW + gap,
      deckW,
      laneW,
      guideX: x0 + labelW + waveW + gap + deckW + gap,
      guideW,
      nowY: Math.round(h * 0.72),
      noteH,
      noteW: laneW * 0.82,
    };
  }

  get layout(): Readonly<Layout> {
    return this.lay;
  }

  /** Where the now line sits, as a share of the height (the controller reads it for its overlays). */
  y(pos: number, s: { viewPos: number; pxPerBeat: number }) {
    return this.lay.nowY - (pos - s.viewPos) * s.pxPerBeat;
  }

  posAt(y: number, s: { viewPos: number; pxPerBeat: number }) {
    return s.viewPos + (this.lay.nowY - y) / s.pxPerBeat;
  }

  laneAt(x: number) {
    const l = Math.floor((x - this.lay.deckX) / this.lay.laneW);
    return l >= 0 && l < this.lanes ? l : -1;
  }

  /** Centre of a lane's target on the now line, in canvas px. */
  target(lane: number) {
    return { x: this.lay.deckX + (lane + 0.5) * this.lay.laneW, y: this.lay.nowY };
  }

  hit(x: number, y: number, s: Scene): Hit {
    const L = this.lay;
    const pos = this.posAt(y, s);
    const lane = this.laneAt(x);
    if (lane < 0) return { zone: x >= L.labelX && x <= L.guideX + L.guideW ? 'side' : 'out', lane, pos };
    // The head nearest the pointer in this lane, within reach.
    const reach = (s.touch ? Math.max(L.noteH * 0.5 + 8, 20) : L.noteH * 0.5 + 4) / s.pxPerBeat;
    let best: DocNote | undefined;
    let bestD = reach;
    const notes = s.doc.notes;
    for (let i = s.doc.firstFrom(pos - reach); i < notes.length && notes[i].pos <= pos + reach; i++) {
      const n = notes[i];
      if (n.lane !== lane) continue;
      const d = Math.abs(n.pos - pos);
      if (d <= bestD) {
        bestD = d;
        best = n;
      }
    }
    return { zone: 'deck', lane, pos, note: best };
  }

  /** Ids of the notes whose heads lie inside a rectangle. */
  notesIn(x0: number, y0: number, x1: number, y1: number, s: Scene): number[] {
    const L = this.lay;
    const [l, r] = x0 < x1 ? [x0, x1] : [x1, x0];
    const [t, b] = y0 < y1 ? [y0, y1] : [y1, y0];
    const from = this.posAt(b, s);
    const to = this.posAt(t, s);
    const out: number[] = [];
    const notes = s.doc.notes;
    for (let i = s.doc.firstFrom(from); i < notes.length && notes[i].pos <= to; i++) {
      const cx = L.deckX + (notes[i].lane + 0.5) * L.laneW;
      if (cx >= l - L.noteW / 2 && cx <= r + L.noteW / 2) out.push(notes[i].id);
    }
    return out;
  }

  draw(s: Scene) {
    const { g } = this;
    const L = this.lay;
    if (!L.w || !L.h) return;
    g.clearRect(0, 0, L.w, L.h);
    const top = this.posAt(0, s);
    const bottom = this.posAt(L.h, s);
    const y = (pos: number) => L.nowY - (pos - s.viewPos) * s.pxPerBeat;
    const songTop = Math.max(0, y(s.grid.end));
    const songBottom = Math.min(L.h, y(s.grid.start));

    this.drawSides(s, songTop, songBottom);

    // The deck: one column per lane, each with a breath of its own colour over the violet.
    for (let l = 0; l < this.lanes; l++) {
      g.fillStyle = `${LANE_HEX[l]}1c`;
      g.fillRect(L.deckX + l * L.laneW, 0, L.laneW, L.h);
    }
    // The lane the cursor is in is a touch lighter all the way up, so it reads from across a room.
    if (s.lane !== null && !s.recording) {
      g.fillStyle = 'rgb(239 234 255 / 0.07)';
      g.fillRect(L.deckX + s.lane * L.laneW, 0, L.laneW, L.h);
    }
    // Outside the song there is nothing to chart.
    g.fillStyle = 'rgb(8 5 26 / 0.62)';
    if (songTop > 0) g.fillRect(L.deckX, 0, L.deckW, songTop);
    if (songBottom < L.h) g.fillRect(L.deckX, songBottom, L.deckW, L.h - songBottom);

    // Grid: snap lines where there is room, beats, bars.
    const sub = s.pxPerBeat / s.snap;
    const first = Math.max(Math.floor(s.grid.start), Math.floor(bottom) - 1);
    const last = Math.min(Math.ceil(s.grid.end), Math.ceil(top) + 1);
    g.lineWidth = 1;
    if (sub >= 7 && s.snap > 1) {
      g.strokeStyle = 'rgb(210 201 250 / 0.1)';
      g.beginPath();
      for (let b = first; b <= last; b++) {
        for (let k = 1; k < s.snap; k++) {
          const yy = Math.round(y(b + k / s.snap)) + 0.5;
          if (yy < songTop || yy > songBottom) continue;
          g.moveTo(L.deckX, yy);
          g.lineTo(L.deckX + L.deckW, yy);
        }
      }
      g.stroke();
    }
    g.font = `700 ${Math.round(L.u * 0.8)}px ${FONT}`;
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    let barNo = -1;
    let beatNo = s.grid.barBeat(first).beat - 1;
    const beatNumbers = s.pxPerBeat >= L.u * 2.4;
    for (let b = first; b <= last; b++) {
      const yy = Math.round(y(b)) + 0.5;
      const bar = s.grid.isBar(b);
      beatNo = bar ? 1 : beatNo + 1;
      if (yy < songTop - 1 || yy > songBottom + 1) continue;
      if (!bar && beatNumbers) {
        // The beats of the bar, counted quietly beside the lanes.
        g.font = `600 ${Math.round(L.u * 0.62)}px ${FONT}`;
        g.fillStyle = 'rgb(196 191 210 / 0.7)';
        g.fillText(String(beatNo), L.labelX + L.labelW - L.u * 0.4, yy);
        g.font = `700 ${Math.round(L.u * 0.8)}px ${FONT}`;
      }
      g.strokeStyle = bar ? 'rgb(200 175 255 / 0.8)' : 'rgb(200 175 255 / 0.34)';
      g.lineWidth = bar ? 2 : 1;
      g.beginPath();
      g.moveTo(L.deckX, yy);
      g.lineTo(L.deckX + L.deckW, yy);
      g.stroke();
      if (bar) {
        if (barNo < 0) barNo = s.grid.barBeat(b).bar;
        else barNo++;
        // Bar numbers thin out when the bars are close together.
        const barPx = s.grid.barLength(b) * s.pxPerBeat;
        const every = barPx >= L.u * 1.5 ? 1 : barPx >= L.u * 0.75 ? 2 : 4;
        if (barNo % every === 0 || barNo === 1) {
          g.fillStyle = '#fff';
          g.fillText(String(barNo), L.labelX + L.labelW - L.u * 0.4, yy);
        }
      }
    }
    // Lane dividers.
    g.strokeStyle = 'rgb(196 180 255 / 0.16)';
    g.lineWidth = 1;
    g.beginPath();
    for (let l = 0; l <= this.lanes; l++) {
      const x = Math.round(L.deckX + l * L.laneW) + 0.5;
      g.moveTo(x, 0);
      g.lineTo(x, L.h);
    }
    g.stroke();

    // Overdrive phrases: a pale wash over the deck with a white bar down its left side, and its name.
    for (const p of s.doc.phrases()) {
      if (p.to < bottom || p.from > top) continue;
      const y0 = y(p.to) - L.noteH * 0.8;
      const y1 = y(p.from) + L.noteH * 0.8;
      g.fillStyle = 'rgb(255 255 255 / 0.12)';
      g.fillRect(L.deckX, y0, L.deckW, y1 - y0);
      g.fillStyle = INK;
      g.fillRect(L.deckX, y0, 4, y1 - y0);
      if (y1 - y0 > L.u * 3 && L.deckW > L.u * 20) {
        g.font = `700 ${Math.round(L.u * 0.85)}px ${FONT}`;
        g.fillText('Overdrive phrase', L.deckX + L.deckW - L.u * 0.5, y0 + L.u * 0.95);
      }
    }

    // A marked stretch: the selection's lavender, laid over the lanes.
    if (s.range) {
      const y0 = y(s.range[1]);
      const y1 = y(s.range[0]);
      g.fillStyle = 'rgb(239 234 255 / 0.17)';
      g.fillRect(L.deckX, y0, L.deckW, y1 - y0);
      // Looped, its ends are pink: this is what is sounding, round and round.
      g.fillStyle = s.loop ? ACT : LIT;
      const edge = s.loop ? 3 : 2;
      g.fillRect(L.deckX, Math.round(y0) - edge / 2, L.deckW, edge);
      g.fillRect(L.deckX, Math.round(y1) - edge / 2, L.deckW, edge);
    }

    // What has gone by is a shade darker.
    if (L.nowY < L.h) {
      g.fillStyle = 'rgb(8 5 26 / 0.26)';
      g.fillRect(L.deckX, L.nowY, L.deckW, L.h - L.nowY);
    }

    this.drawNow(s);

    // Notes: long ones first, so a head is never under a neighbour's tail.
    const notes = s.doc.notes;
    const from = s.doc.firstFrom(bottom - 64);
    const now = performance.now();
    // The chevrons in a neck run toward its tip while the song plays (unless motion is reduced).
    const chevrons = s.playing && document.documentElement.dataset.motion !== 'reduced' ? now / 1000 : 0;
    for (let i = from; i < notes.length && notes[i].pos <= top + 1; i++) {
      const n = notes[i];
      const held = s.held[n.lane] === n.id;
      const len = held ? Math.max(n.len, s.viewPos - n.pos) : n.len;
      if (len <= 0 || n.pos + len < bottom - 1) continue;
      this.drawTail(n, len, y(n.pos), y(n.pos + len), s.selection.has(n.id), chevrons);
    }
    for (let i = from; i < notes.length && notes[i].pos <= top + 1; i++) {
      const n = notes[i];
      if (n.pos < bottom - 1) continue;
      this.drawHead(n, y(n.pos), s.selection.has(n.id));
    }
    if (s.ghost && !s.playing) {
      const cx = L.deckX + (s.ghost.lane + 0.5) * L.laneW;
      g.globalAlpha = 0.4;
      this.pill(cx, y(s.ghost.pos), L.noteW, L.noteH);
      g.fillStyle = LANE_HEX[s.ghost.lane];
      g.fill();
      g.globalAlpha = 1;
    }

    // A lane that was just struck (a note passing in playback, a press while recording) flashes.
    for (let l = 0; l < this.lanes; l++) {
      const age = now - (s.struck[l] ?? -1e9);
      if (age > 220) continue;
      const t = this.target(l);
      g.globalAlpha = 1 - age / 220;
      g.shadowColor = LANE_HEX[l];
      g.shadowBlur = L.u * 1.2;
      this.pill(t.x, t.y, L.noteW + 6, L.noteH + 6);
      g.fillStyle = LANE_RIM[l];
      g.fill();
      g.shadowBlur = 0;
      g.globalAlpha = 1;
    }

    if (s.marquee) {
      const m = s.marquee;
      g.fillStyle = 'rgb(239 234 255 / 0.16)';
      g.fillRect(m.x0, m.y0, m.x1 - m.x0, m.y1 - m.y0);
      g.strokeStyle = LIT;
      g.lineWidth = 1.5;
      g.strokeRect(Math.round(m.x0) + 0.5, Math.round(m.y0) + 0.5, Math.round(m.x1 - m.x0), Math.round(m.y1 - m.y0));
    }
  }

  /** The now line across the waveform and the lanes, and the cursor's ring on its lane. */
  private drawNow(s: Scene) {
    const { g } = this;
    const L = this.lay;
    const colour = s.recording ? ACT : INK;
    g.fillStyle = colour;
    g.shadowColor = colour;
    g.shadowBlur = L.u * 0.85;
    g.beginPath();
    g.roundRect(L.waveX - L.u * 0.2, L.nowY - 2, L.waveW + L.deckW + L.u * 1.1, 4, 2);
    g.fill();
    g.shadowBlur = 0;
    if (s.lane !== null && !s.recording) {
      const t = this.target(s.lane);
      g.shadowColor = 'rgb(11 10 15 / 0.7)';
      g.shadowBlur = L.u * 0.6;
      this.pill(t.x, t.y, L.noteW + 12, L.noteH + 12);
      g.strokeStyle = FOCUS;
      g.lineWidth = 3;
      g.stroke();
      g.shadowBlur = 0;
      g.shadowOffsetY = 0;
    }
  }

  private pill(cx: number, cy: number, w: number, h: number) {
    const { g } = this;
    g.beginPath();
    g.roundRect(cx - w / 2, cy - h / 2, w, h, h * 0.42);
  }

  /**
   * A hold: a block of its lane's colour as long as it is held; or, for a hold that
   * must be let go on time, a neck: a wide channel of tinted glass framed in pale glass, chevrons
   * inside it pointing to the pale crystal tip it ends in where it is let go. `time` (seconds) moves
   * the chevrons toward the tip, as they run on the highway.
   */
  private drawTail(n: DocNote, len: number, yHead: number, yEnd: number, selected: boolean, time: number) {
    const { g } = this;
    const L = this.lay;
    const cx = L.deckX + (n.lane + 0.5) * L.laneW;
    if (len <= 0) return;
    if (!n.release) {
      // A block as wide as the note, in its lane's colour (white in an overdrive phrase).
      const w = L.noteW;
      const face = n.phrase >= 0 ? '#e4ecfb' : LANE_HEX[n.lane];
      const fill = g.createLinearGradient(0, yEnd, 0, yHead);
      fill.addColorStop(0, face);
      fill.addColorStop(1, `${face}bb`);
      g.beginPath();
      g.roundRect(cx - w / 2, yEnd - L.noteH / 2, w, yHead - yEnd + L.noteH, L.noteH * 0.42);
      g.globalAlpha = 0.8;
      g.fillStyle = fill;
      g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = 'rgb(255 255 255 / 0.45)';
      g.lineWidth = 2;
      g.stroke();
      if (selected) {
        g.strokeStyle = LIT;
        g.lineWidth = 3;
        g.beginPath();
        g.roundRect(cx - w / 2 - 4, yEnd - L.noteH / 2 - 4, w + 8, yHead - yEnd + L.noteH + 8, L.noteH * 0.5);
        g.stroke();
      }
      return;
    }
    const hw = L.noteW * 0.31;
    const tip = Math.min(hw * 1.3, (yHead - yEnd) * 0.6);
    const shoulder = yEnd + tip;
    const up = tile(n, 'up');
    const low = tile(n, 'low');
    const base = tile(n, 'base');
    const tint = blend(scale(low, 0.75), up, 0.08);
    const neck = () => {
      g.beginPath();
      g.moveTo(cx - hw, yHead);
      g.lineTo(cx - hw, shoulder);
      g.lineTo(cx, yEnd);
      g.lineTo(cx + hw, shoulder);
      g.lineTo(cx + hw, yHead);
      g.closePath();
    };
    // The glass, a little lighter down its middle.
    const across = g.createLinearGradient(cx - hw, 0, cx + hw, 0);
    across.addColorStop(0, css(scale(tint, 0.8)));
    across.addColorStop(0.5, css(scale(tint, 1.1)));
    across.addColorStop(1, css(scale(tint, 0.8)));
    neck();
    g.fillStyle = across;
    g.globalAlpha = 0.92;
    g.fill();
    g.globalAlpha = 1;
    // Chevrons pointing to the tip, a little over a neck's width apart.
    g.save();
    g.beginPath();
    g.rect(cx - hw, shoulder, hw * 2, Math.max(0, yHead - shoulder));
    g.clip();
    const gap = hw * 2.4;
    const fall = hw * 0.85;
    g.strokeStyle = css(blend(scale(tint, 1.6), blend(up, base, 0.45), 0.5), 0.24);
    g.lineWidth = gap * 0.24;
    g.lineJoin = 'miter';
    const shift = (((time * hw * 6) % gap) + gap) % gap;
    for (let yc = shoulder + gap * 0.4 - shift; yc < yHead + fall; yc += gap) {
      g.beginPath();
      g.moveTo(cx - hw - 2, yc + fall);
      g.lineTo(cx, yc);
      g.lineTo(cx + hw + 2, yc + fall);
      g.stroke();
    }
    // Light from the tip falls a little way into the glass under it.
    const glow = g.createLinearGradient(0, shoulder, 0, shoulder + hw * 1.4);
    glow.addColorStop(0, css(scale(blend(base, tint, 0.55), 0.75), 0.6));
    glow.addColorStop(1, css(scale(blend(base, tint, 0.55), 0.75), 0));
    g.fillStyle = glow;
    g.fillRect(cx - hw, shoulder, hw * 2, hw * 1.4);
    g.restore();
    // The tip: pale crystal with a darker facet inside a near-white rim, a bright line across its foot.
    g.beginPath();
    g.moveTo(cx - hw, shoulder);
    g.lineTo(cx, yEnd);
    g.lineTo(cx + hw, shoulder);
    g.closePath();
    g.fillStyle = css(scale(blend(base, WHITE, 0.6), 0.86));
    g.fill();
    g.beginPath();
    g.moveTo(cx - hw * 0.55, shoulder - 1.5);
    g.lineTo(cx, yEnd + tip * 0.42);
    g.lineTo(cx + hw * 0.55, shoulder - 1.5);
    g.closePath();
    g.fillStyle = css(scale(blend(base, WHITE, 0.45), 0.68));
    g.fill();
    g.fillStyle = css(blend(base, WHITE, 0.72));
    g.fillRect(cx - hw, shoulder - 1.25, hw * 2, 2.5);
    // The frame: pale glass down both sides and round the tip.
    neck();
    g.strokeStyle = css(blend(base, WHITE, 0.4));
    g.lineWidth = 2.5;
    g.lineJoin = 'round';
    g.stroke();
    if (selected) {
      g.strokeStyle = LIT;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx - hw - 4, yHead);
      g.lineTo(cx - hw - 4, shoulder);
      g.lineTo(cx, yEnd - 5);
      g.lineTo(cx + hw + 4, shoulder);
      g.lineTo(cx + hw + 4, yHead);
      g.stroke();
    }
  }

  private drawHead(n: DocNote, cy: number, selected: boolean) {
    const { g } = this;
    const L = this.lay;
    const cx = L.deckX + (n.lane + 0.5) * L.laneW;
    const phrase = n.phrase >= 0;
    // The tile of a hold that must be let go on time is lighter glass, as on the highway.
    const glass = n.release && n.len > 0 && !phrase;
    const face = g.createLinearGradient(0, cy - L.noteH / 2, 0, cy + L.noteH / 2);
    face.addColorStop(0, phrase ? '#ffffff' : glass ? css(blend(tile(n, 'up'), WHITE, 0.25)) : LANE_HEX[n.lane]);
    face.addColorStop(1, phrase ? '#c9d6f2' : glass ? css(tile(n, 'up')) : LANE_LOW[n.lane]);
    this.pill(cx, cy, L.noteW, L.noteH);
    g.fillStyle = face;
    g.fill();
    // In a phrase every tile is white, so its rim says which lane it is.
    g.strokeStyle = phrase ? LANE_HEX[n.lane] : 'rgb(255 255 255 / 0.5)';
    g.lineWidth = 2;
    g.stroke();
    if (shapes) this.drawShape(n.lane, cx, cy, L.noteH * 0.3);
    if (selected) {
      g.shadowColor = 'rgb(0 0 0 / 0.6)';
      g.shadowBlur = 8;
      g.shadowOffsetY = 4;
      this.pill(cx, cy, L.noteW + 9, L.noteH + 9);
      g.strokeStyle = LIT;
      g.lineWidth = 3;
      g.stroke();
      g.shadowBlur = 0;
      g.shadowOffsetY = 0;
    }
  }

  /** A lane's shape as the highway has it (see laneShapes in Highway.ts), white in a dark line. */
  private drawShape(lane: number, x: number, y: number, r: number) {
    const { g } = this;
    const outline = (points: [number, number][]) => points.forEach(([px, py]) => g.lineTo(x + px * r, y + py * r));
    g.beginPath();
    if (lane === 0) g.arc(x, y, r * 0.86, 0, Math.PI * 2);
    else if (lane === 1)
      outline([
        [0, -1.04],
        [0.9, 0.52],
        [-0.9, 0.52],
      ]);
    else if (lane === 2) g.rect(x - r * 0.76, y - r * 0.76, r * 1.52, r * 1.52);
    else if (lane === 3) {
      const [a, b] = [0.3, 0.98];
      outline([
        [-a, -b],
        [a, -b],
        [a, -a],
        [b, -a],
        [b, a],
        [a, a],
        [a, b],
        [-a, b],
        [-a, a],
        [-b, a],
        [-b, -a],
        [-a, -a],
      ]);
    } else
      outline([
        [0, -1.07],
        [1.07, 0],
        [0, 1.07],
        [-1.07, 0],
      ]);
    g.closePath();
    g.lineJoin = 'round';
    g.lineWidth = r * 0.7;
    g.strokeStyle = '#0b0a14';
    g.stroke();
    g.fillStyle = '#ffffff';
    g.fill();
  }

  /** The strips beside the deck: the waveform on the left, the guide on the right. */
  private drawSides(s: Scene, songTop: number, songBottom: number) {
    const { g } = this;
    const L = this.lay;
    const p = s.peaks;
    if (p) {
      const mid = L.waveX + L.waveW / 2;
      const half = L.waveW / 2 - 3;
      const y0 = Math.max(0, Math.floor(songTop));
      const y1 = Math.min(L.h, Math.ceil(songBottom));
      // A stack of bars, moving with the song: what has been played is the deeper violet.
      const thick = Math.max(3, Math.round(L.u * 0.3));
      const every = thick * 1.8;
      // Bars stand at fixed places in the song (not on the screen), so they do not change shape as it scrolls.
      const perBar = every / s.pxPerBeat;
      const lo = Math.floor(this.posAt(y1, s) / perBar);
      const hi = Math.ceil(this.posAt(y0, s) / perBar);
      for (let k = lo; k <= hi; k++) {
        const yy = this.y(k * perBar, s);
        if (yy < y0 || yy > y1) continue;
        const t0 = s.grid.time(k * perBar - perBar / 2);
        const t1 = s.grid.time(k * perBar + perBar / 2);
        const i0 = Math.max(0, Math.floor(t0 * p.perSec));
        const i1 = Math.floor(t1 * p.perSec);
        const step = Math.max(1, Math.floor((i1 - i0) / 24));
        let amp = 0;
        for (let i = i0; i <= i1 && i < p.max.length; i += step) amp = Math.max(amp, p.max[i], -p.min[i]);
        const w = Math.max(thick / 2, Math.min(1, amp) * half);
        g.fillStyle = yy > L.nowY ? '#7b4dff' : '#a78bff';
        g.beginPath();
        g.roundRect(mid - w, yy - thick / 2, w * 2, thick, thick / 2);
        g.fill();
      }
    }
    if (s.sounds?.length) {
      // Where sounds start: a tick on the lanes' side of the waveform (brighter when notes snap to them).
      const top = this.posAt(0, s);
      const bottom = this.posAt(L.h, s);
      const w = Math.max(5, L.u * 0.5);
      g.fillStyle = 'rgb(246 243 255 / 0.9)';
      let lo = 0;
      let hi = s.sounds.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (s.sounds[mid] < bottom) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < s.sounds.length && s.sounds[i] <= top; i++) {
        const yy = Math.round(this.y(s.sounds[i], s));
        if (yy < songTop || yy > songBottom) continue;
        g.fillRect(L.waveX + L.waveW - w, yy - 1, w, 2);
      }
    }
    if (L.guideW && s.guide) {
      const top = this.posAt(0, s);
      const bottom = this.posAt(L.h, s);
      const inner = L.guideW - L.u * 0.7;
      const x0 = L.guideX + L.u * 0.35;
      const bar = Math.max(4, L.u * 0.36);
      for (const m of s.guide) {
        if (m.pos + m.len < bottom || m.pos > top) continue;
        const yy = this.y(m.pos, s);
        // A mark is at least a dot, so a drum hit shows as clearly as a held note.
        const hgt = Math.max(bar, m.len * s.pxPerBeat);
        g.fillStyle = `rgb(226 219 255 / ${(0.45 + 0.5 * m.strength).toFixed(2)})`;
        g.beginPath();
        g.roundRect(x0 + m.x * (inner - bar), yy - hgt + bar / 2, bar, hgt, bar / 2);
        g.fill();
      }
    }
  }
}

/** The whole song on one line: where the notes are, what is marked and where "now" is. */
export function drawOverview(canvas: HTMLCanvasElement, s: Scene, visibleBeats: number) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const d = Math.max(0.001, s.grid.duration);
  const x = (pos: number) => (Math.min(d, Math.max(0, s.grid.time(pos))) / d) * w;
  const nowX = x(s.viewPos);
  const p = s.peaks;
  if (p) {
    // The song's loudness as a row of bars: violet up to now, dim beyond it.
    const wide = 7;
    const every = 10;
    const n = Math.max(1, Math.floor((w - 8) / every));
    for (let k = 0; k < n; k++) {
      const x0 = 5 + k * every;
      const i0 = Math.floor((x0 / w) * d * p.perSec);
      const i1 = Math.min(p.max.length - 1, Math.floor(((x0 + every) / w) * d * p.perSec));
      const step = Math.max(1, Math.floor((i1 - i0) / 24));
      let amp = 0;
      for (let i = i0; i <= i1; i += step) amp = Math.max(amp, p.max[i] ?? 0, -(p.min[i] ?? 0));
      const hh = Math.max(4, Math.min(1, amp) * (h - 18));
      g.fillStyle = x0 < nowX ? '#a78bff' : '#55497a';
      g.beginPath();
      g.roundRect(x0, h - 8 - hh, wide, hh, 2);
      g.fill();
    }
  }
  // Notes as a row of fine ticks along the foot, phrases in white along the top.
  const notes = s.doc.notes;
  g.fillStyle = 'rgb(255 255 255 / 0.55)';
  let lastPx = -1;
  for (const n of notes) {
    const px = Math.floor(x(n.pos));
    if (px === lastPx) continue;
    lastPx = px;
    g.fillRect(px, h - 4, 1, 3);
  }
  g.fillStyle = INK;
  for (const ph of s.doc.phrases()) g.fillRect(x(ph.from), 0, Math.max(2, x(ph.to) - x(ph.from)), 3);
  if (s.range) {
    g.fillStyle = 'rgb(239 234 255 / 0.3)';
    g.fillRect(x(s.range[0]), 0, Math.max(2, x(s.range[1]) - x(s.range[0])), h);
  }
  // What the lanes show right now, and the now line itself.
  const a = x(s.viewPos - visibleBeats * 0.28);
  const b = x(s.viewPos + visibleBeats * 0.72);
  g.strokeStyle = 'rgb(255 255 255 / 0.4)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.roundRect(Math.min(a, w - 4) + 0.75, 0.75, Math.max(3, b - a) - 1.5, h - 1.5, 3);
  g.stroke();
  g.fillStyle = INK;
  g.fillRect(Math.round(nowX) - 2, 0, 4, h);
}
