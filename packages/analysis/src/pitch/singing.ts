import { percentile } from '../dsp/onsets.ts';
import type { PitchContour } from '../types.ts';

/**
 * Which notes a voice sang, from its pitch over time (PitchContour).
 *
 * A singer hardly ever holds one pitch: notes are scooped into, slid between and carried on a
 * vibrato of up to a semitone either way. So the notes are not read off frame by frame. They are
 * the few steady pitches that together explain the whole contour best, found exactly by dynamic
 * programming: every frame a note covers costs what it is off the note's pitch, unvoiced or in a
 * dip of the loudness, and every note costs a fixed amount, which a new one has to earn. (The costs
 * are those of `segment_notes` in SwiftF0, Lars Nieradzik, MIT.) What remains is taking the slides
 * that came out as notes of their own into the notes they lead to.
 */
export interface SungNote {
  t: number;
  dur: number;
  /** The pitch it was sung at, in fractional MIDI. */
  fine: number;
  /** How much the pitch moved around it (standard deviation, semitones): nearly none for an instrument. */
  bend: number;
  /** 0..1: how sure the pitch is over the note. */
  sure: number;
}

/** What a note costs, in frames spent a semitone off pitch: a pitch that lasts less than this (s) is part of its neighbour. */
const HOLD = 0.08;
/** No frame counts as further off than this (semitones), so a slip of an octave does not end a note. */
const FAR = 2;
/** Loudness dips of up to this many dB are the voice's own unsteadiness. */
const DIP = 3;
/** Seconds either side over which a dip is looked for. */
const DIP_REACH = 0.064;
/** Steps the pitches of notes are looked for in, a semitone. */
const STEPS = 10;
/** A note keeps within STEADY semitones of its pitch for STEADY_TIME somewhere; a slide does not. */
const STEADY = 0.6;
const STEADY_TIME = 0.06;
/** Frames this close (s) belong to one breath of sound. */
const TOUCH = 0.04;

/** A run of frames, `from` up to and not including `to`, sung on one pitch. */
interface Span {
  from: number;
  to: number;
  fine: number;
}

/** The loudness (dB) of the 32 ms around each frame of the contour. */
function loudnessAt(signal: Float32Array, sr: number, c: PitchContour): Float32Array {
  const half = Math.round(0.016 * sr);
  return Float32Array.from(c.midi, (_, f) => {
    const at = Math.round(f * c.hop * sr);
    const a = Math.max(0, at - half);
    const b = Math.min(signal.length, at + half);
    let sum = 0;
    for (let i = a; i < b; i++) sum += signal[i] * signal[i];
    return 20 * Math.log10(Math.max(1e-7, Math.sqrt(sum / Math.max(1, b - a))));
  });
}

/** The notes that explain the contour best (see above). `heard` is each frame's confidence, 0 where there is nothing to hear. */
function spans(midi: Float32Array, heard: Float32Array, db: Float32Array, hop: number): Span[] {
  const n = midi.length;
  let lo = Infinity;
  let hi = -Infinity;
  for (let f = 0; f < n; f++) {
    if (heard[f] < 0.5) continue;
    lo = Math.min(lo, midi[f]);
    hi = Math.max(hi, midi[f]);
  }
  if (lo > hi) return [];
  const low = Math.floor(lo * STEPS);
  const count = Math.ceil(hi * STEPS) - low + 1;
  const reach = Math.round(DIP_REACH / hop);
  const start = HOLD / hop;
  // For each pitch, the least a note on it that is still going has cost, and where it began.
  const open = new Float64Array(count).fill(Infinity);
  const began = new Int32Array(count);
  const back = new Int32Array(n + 1);
  const pitch = new Int32Array(n + 1).fill(-1);
  let best = 0;
  for (let f = 0; f < n; f++) {
    let left = -Infinity;
    let right = -Infinity;
    for (let k = 0; k <= reach; k++) {
      left = Math.max(left, db[Math.max(0, f - k)]);
      right = Math.max(right, db[Math.min(n - 1, f + k)]);
    }
    const c = Math.min(0.99, Math.max(0.01, heard[f]));
    const any = -Math.log(c / (1 - c)) + Math.max(0, Math.min(left, right) - db[f] - DIP);
    const fresh = best + start;
    let least = Infinity;
    let on = 0;
    for (let p = 0; p < count; p++) {
      if (fresh < open[p]) {
        open[p] = fresh;
        began[p] = f;
      }
      open[p] += any + heard[f] * Math.min(FAR, Math.abs((low + p) / STEPS - midi[f]));
      if (open[p] < least) {
        least = open[p];
        on = p;
      }
    }
    if (least < best) {
      best = least;
      back[f + 1] = began[on];
      pitch[f + 1] = on;
    } else back[f + 1] = f;
  }
  const out: Span[] = [];
  for (let b = n; b > 0; b = back[b]) if (pitch[b] >= 0) out.push({ from: back[b], to: b, fine: (low + pitch[b]) / STEPS });
  return out.reverse();
}

/** Whether a note stays on its pitch for a moment anywhere, rather than only passing it. */
function steady(s: Span, midi: Float32Array, hop: number): boolean {
  let run = 0;
  for (let f = s.from; f < s.to; f++) {
    run = Math.abs(midi[f] - s.fine) <= STEADY ? run + 1 : 0;
    if (run * hop >= STEADY_TIME) return true;
  }
  return false;
}

/**
 * Slides taken into the notes around them. A slide up to a note after a pause is how that note
 * begins, so the note starts with it; one between two notes is shared, the second starting halfway;
 * one that ends a note, falling away, belongs to it. A slide with nothing around it stays: a
 * shouted or spoken syllable is one.
 */
function withoutSlides(all: Span[], midi: Float32Array, hop: number): Span[] {
  const touch = TOUCH / hop;
  const out: Span[] = [];
  for (let i = 0; i < all.length; i++) {
    const s = { ...all[i] };
    if (steady(s, midi, hop)) {
      out.push(s);
      continue;
    }
    const before = out[out.length - 1];
    const after = all[i + 1];
    const joinsBefore = !!before && s.from - before.to <= touch;
    if (after && after.from - s.to <= touch) all[i + 1] = { ...after, from: joinsBefore ? Math.round((s.from + s.to) / 2) : s.from };
    else if (joinsBefore) before.to = s.to;
    else out.push(s);
  }
  return out;
}

/** The pitch in the middle of what is voiced between two times (fractional MIDI), or undefined where nothing much is. */
export function pitchBetween({ midi, confidence, hop }: PitchContour, from: number, to: number): number | undefined {
  const voiced: number[] = [];
  for (let f = Math.max(0, Math.round(from / hop)); f < Math.min(midi.length, to / hop); f++)
    if (confidence[f] >= 0.5) voiced.push(midi[f]);
  return voiced.length >= 3 ? percentile(voiced, 0.5) : undefined;
}

/** The notes sung in a stem, in order. Frames quieter than `quietest` (a level, 0..1 of full scale) are not heard. */
export function sungNotes(signal: Float32Array, sr: number, contour: PitchContour, quietest: number): SungNote[] {
  const { midi, hop } = contour;
  const db = loudnessAt(signal, sr, contour);
  const floor = 20 * Math.log10(Math.max(1e-7, quietest));
  const heard = contour.confidence.map((c, f) => (db[f] < floor ? 0 : c));
  return withoutSlides(spans(midi, heard, db, hop), midi, hop).map((s) => {
    const pitched: number[] = [];
    let sure = 0;
    for (let f = s.from; f < s.to; f++) {
      sure += heard[f];
      if (heard[f] >= 0.5) pitched.push(midi[f]);
    }
    // Around the middle of what was sung: the slides at either end are not vibrato.
    const mid = percentile(pitched, 0.5);
    const near = pitched.filter((m) => Math.abs(m - mid) < FAR);
    const bend = Math.sqrt(near.reduce((sum, m) => sum + (m - mid) ** 2, 0) / Math.max(1, near.length));
    return { t: s.from * hop, dur: (s.to - s.from) * hop, fine: s.fine, bend, sure: sure / (s.to - s.from) };
  });
}
