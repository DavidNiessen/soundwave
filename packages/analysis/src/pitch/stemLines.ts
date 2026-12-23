import { bandFlux, normalize, percentile, pickPeaks } from '../dsp/onsets.ts';
import { highpass, lowpass, refineOnset } from '../dsp/refine.ts';
import { stft } from '../dsp/stft.ts';
import type { PitchContour, PitchedNote } from '../types.ts';
import { dropStrayVocals } from './lines.ts';
import { pitchBetween, sungNotes } from './singing.ts';

/**
 * Lines from separated stems, timed by what you can hear.
 *
 * The transcriber's note starts are a poor rhythm source: vibrato and slides split one sung note
 * into several, reverb and pads produce notes without an attack, and soft syllables start late.
 * So each line is built from the stem's own audible attacks (spectral-flux onsets, refined to the
 * waveform), and the transcription only decides which pitch each attack is.
 */

const HOP = 512;
/** Attacks closer than this merge into one note. */
const MIN_IOI = 0.07;

export interface StemInput {
  signal: Float32Array;
  sr: number;
  /** Polyphonic transcription of this stem. */
  notes: PitchedNote[];
  /** Beat times, when known: steady strumming is looked for on the eighth-note grid. */
  beats?: number[];
  /**
   * How loud the whole song is (see loudness). A stem's level is judged against its own loud
   * parts, and against this too: nothing far quieter than the song counts as loud, so the faint
   * residue left in a stem the song hardly has never reads as playing.
   */
  mixLoudness?: number;
}

/** A stem's level is never judged against less than this share of the song's loudness. */
const MIX_FLOOR = 0.05;

interface Attack {
  t: number;
  strength: number;
}

interface Envelope {
  fps: number;
  rms: Float32Array;
  /** 95th percentile, the "loud" reference. */
  ref: number;
}

/** How loud a signal is: the 95th percentile of its short-term level, its "loud" parts. */
export function loudness(signal: Float32Array): number {
  const n = Math.floor(signal.length / HOP);
  if (n < 1) return 0;
  const rms = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let s = 0;
    for (let i = f * HOP; i < (f + 1) * HOP; i++) s += signal[i] * signal[i];
    rms[f] = Math.sqrt(s / HOP);
  }
  return percentile(rms, 0.95);
}

function envelope(signal: Float32Array, sr: number, mixLoudness = 0): Envelope {
  const n = Math.ceil(signal.length / HOP);
  const rms = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let s = 0;
    const a = f * HOP;
    const b = Math.min(signal.length, a + HOP);
    for (let i = a; i < b; i++) s += signal[i] * signal[i];
    rms[f] = Math.sqrt(s / Math.max(1, b - a));
  }
  return { fps: sr / HOP, rms, ref: Math.max(percentile(rms, 0.95), mixLoudness * MIX_FLOOR) || 1 };
}

const level = (env: Envelope, from: number, to: number) => {
  const a = Math.max(0, Math.floor(from * env.fps));
  const b = Math.min(env.rms.length, Math.max(a + 1, Math.ceil(to * env.fps)));
  let s = 0;
  for (let f = a; f < b; f++) s += env.rms[f];
  return s / (b - a) / env.ref;
};

/** A stem's sound in one band: its flux (normalised) and the waveform filtered to the band. */
interface Band {
  flux: Float32Array;
  filtered: Float32Array;
}

function band(signal: Float32Array, sr: number, loHz: number, hiHz: number): Band {
  const spec = stft(signal, sr, 2048, HOP);
  return { flux: normalize(bandFlux(spec.mag, spec, loHz, hiHz)), filtered: highpass(lowpass(signal, sr, hiHz), sr, loHz) };
}

/** Audible attacks in a stem: flux peaks in a band, moved to the attack in the filtered waveform. */
export function attacks(
  signal: Float32Array,
  sr: number,
  loHz: number,
  hiHz: number,
  delta = 0.08,
  heard = band(signal, sr, loHz, hiHz),
): Attack[] {
  const { flux, filtered } = heard;
  const fps = sr / HOP;
  const peaks = pickPeaks(flux, { maxWin: 2, avgWin: Math.round(0.2 * fps), delta, wait: Math.round(MIN_IOI * fps) });
  const out: Attack[] = [];
  for (const f of peaks) {
    const t = refineOnset(filtered, sr, f / fps, 0.03, 0.09);
    const prev = out[out.length - 1];
    if (prev && t - prev.t < MIN_IOI) {
      prev.strength = Math.max(prev.strength, flux[f]);
      continue;
    }
    out.push({ t, strength: Math.min(1, flux[f]) });
  }
  return out;
}

/**
 * A real attack is loud enough and followed by at least as much sound as just before it. The end
 * of a note can splatter across the spectrum and look like an attack, but it is followed by less.
 */
function isOnset(env: Envelope, t: number, minLevel: number, keep = 0.9): boolean {
  const after = level(env, t + 0.01, t + 0.1);
  return after >= minLevel && after >= level(env, t - 0.1, t - 0.01) * keep;
}

/** Notes sounding at time t (started up to `lead` seconds later count as sounding). */
const soundingAt = (notes: PitchedNote[], t: number, lead = 0) => notes.filter((n) => n.t <= t + lead && n.t + n.dur > t);

/** Notes that start with an attack at time t, as the transcription times them. */
const struckAt = (notes: PitchedNote[], t: number) => notes.filter((n) => n.t >= t - 0.05 && n.t <= t + 0.08);

/** When the sound has faded below `frac` of its level just after `t`. */
function fadeEnd(env: Envelope, t: number, limit: number, frac: number): number {
  const peak = level(env, t, t + 0.08);
  const start = Math.floor((t + 0.08) * env.fps);
  const stop = Math.min(env.rms.length, Math.ceil(limit * env.fps));
  for (let f = start; f < stop; f++) if (env.rms[f] / env.ref < peak * frac) return f / env.fps;
  return limit;
}

/** Quietest level (relative to the stem's loud parts) at which a syllable still counts. */
const VOCAL_MIN_LEVEL = 0.1;
/** Unpitched sounds quieter than this are breaths, not syllables. */
const SPOKEN_MIN_LEVEL = 0.25;
/** Spectral flux jump that starts a syllable without a pitch. */
const SPOKEN_ATTACK_DELTA = 0.12;
/** How far (s) a syllable without a pitch may look for a sung one to borrow. */
const BORROW_WINDOW = 0.5;
/** Shortest syllable kept (s): quick rap syllables are often barely longer than this. */
const MIN_SYLLABLE = 0.04;

/** How much a spoken syllable's pitch moves, as a rule (see PitchedNote.bend): speech holds no note. */
const SPOKEN_BEND = 0.3;

/** The pitch of the sung note nearest to a time, when one is near enough. */
function nearestPitch(sung: PitchedNote[], t: number): number | undefined {
  let best: number | undefined;
  let least = BORROW_WINDOW;
  for (const n of sung) {
    const away = Math.max(n.t - t, t - (n.t + n.dur));
    if (away < least) {
      least = away;
      best = n.fine;
    }
  }
  return best;
}

export interface VoiceInput extends Omit<StemInput, 'notes' | 'beats'> {
  /** The voice's pitch over time. */
  contour: PitchContour;
}

/**
 * Sung line: the notes found in the voice's pitch (see singing.ts), each settled onto the semitone
 * that was meant. Loud syllables between them that hold no pitch (rapped, spoken, shouted) take the
 * one they pass through, or without any the nearest sung one; breaths produce nothing.
 */
export function vocalLineFromStem({ signal, sr, contour, mixLoudness }: VoiceInput): PitchedNote[] {
  const env = envelope(signal, sr, mixLoudness);
  const out: PitchedNote[] = sungNotes(signal, sr, contour, env.ref * VOCAL_MIN_LEVEL)
    .filter((n) => n.dur >= MIN_SYLLABLE)
    .map(({ t, dur, fine, bend, sure }) => ({
      t,
      dur,
      midi: Math.round(fine),
      strength: Math.min(1, 0.4 * sure + 0.6 * Math.min(1, level(env, t, t + Math.min(dur, 0.3)))),
      bend,
      fine,
    }));

  const sung = [...out];
  const spoken = attacks(signal, sr, 120, 6000, SPOKEN_ATTACK_DELTA).filter((a) => isOnset(env, a.t, SPOKEN_MIN_LEVEL, 0.5));
  spoken.forEach((a, i) => {
    // The consonant of a sung note comes just before its pitch, and is not a syllable of its own.
    if (sung.some((n) => a.t > n.t - 0.12 && a.t < n.t + n.dur + 0.03)) return;
    const next = Math.min(spoken[i + 1]?.t ?? Infinity, sung.find((n) => n.t > a.t)?.t ?? Infinity, a.t + 0.25);
    const end = Math.min(next - 0.02, fadeEnd(env, a.t, next, 0.3));
    if (end - a.t < MIN_SYLLABLE) return;
    const fine = pitchBetween(contour, a.t, end) ?? nearestPitch(sung, a.t);
    if (fine !== undefined)
      out.push({ t: a.t, dur: end - a.t, midi: Math.round(fine), strength: 0.4 + a.strength * 0.4, bend: SPOKEN_BEND, fine });
  });
  out.sort((x, y) => x.t - y.t);
  // A note or two alone in a long break is usually bleed from an instrument.
  return dropStrayVocals(stabilizePitches(out), (n) => level(env, n.t, n.t + Math.min(0.3, Math.max(0.1, n.dur))));
}

/**
 * Singers slide and drift: a held E can read as E one time and F the next. Within a phrase, notes
 * whose fine pitches lie within PITCH_MERGE semitones of each other are one sung note; each group
 * gets the median of its fine pitches, corrected by the song's overall tuning, rounded. Repeated
 * notes then stay in one lane and real steps still move.
 *
 * A group never spans more than PITCH_SPAN: in a long phrase the fine pitches of neighbouring notes
 * (a step sung a little flat, a slide between them) fill the gaps between semitones, and chaining
 * them would make the whole phrase one pitch. A group that is too wide splits at its widest gap.
 */
const PITCH_MERGE = 0.5;
const PITCH_SPAN = 1;

/** Splits ascending values into runs at gaps over PITCH_MERGE, then each run at its widest gaps until it spans at most PITCH_SPAN. */
function pitchGroups(sorted: number[], fine: (i: number) => number): number[][] {
  const runs: number[][] = [];
  for (const i of sorted) {
    const run = runs[runs.length - 1];
    if (run && fine(i) - fine(run[run.length - 1]) <= PITCH_MERGE) run.push(i);
    else runs.push([i]);
  }
  const out: number[][] = [];
  const split = (g: number[]) => {
    if (g.length < 2 || fine(g[g.length - 1]) - fine(g[0]) <= PITCH_SPAN) return void out.push(g);
    let at = 1;
    for (let k = 2; k < g.length; k++) if (fine(g[k]) - fine(g[k - 1]) > fine(g[at]) - fine(g[at - 1])) at = k;
    split(g.slice(0, at));
    split(g.slice(at));
  };
  runs.forEach(split);
  return out;
}

/** How far (semitones) a pitch may be pulled towards a note the singer sings a lot. */
const FAMILIAR = 0.25;
/** A note this close to its semitone says clearly which one it is. */
const CLEAR = 0.25;

/**
 * Which semitone a pitch (tuning taken off) was meant as. A pitch near the middle between two is the
 * one the singer sings clearly elsewhere, in any octave: a melody has a scale, and rounding alone
 * would put notes in it that the song does not have.
 */
function pitchMeant(notes: PitchedNote[], tuning: number): (pitch: number) => number {
  const sung = new Float64Array(12);
  for (const n of notes) {
    const p = n.fine! - tuning;
    if (Math.abs(p - Math.round(p)) <= CLEAR) sung[((Math.round(p) % 12) + 12) % 12] += n.dur;
  }
  // From a tenth of the song's singing on, a note is as familiar as any other.
  const enough = sung.reduce((a, b) => a + b, 0) / 10 || 1;
  const cost = (p: number, semitone: number) => Math.abs(p - semitone) - FAMILIAR * Math.min(1, sung[((semitone % 12) + 12) % 12] / enough);
  return (p) => {
    const low = Math.floor(p);
    return cost(p, low) <= cost(p, low + 1) ? low : low + 1;
  };
}

export function stabilizePitches(notes: PitchedNote[]): PitchedNote[] {
  const withFine = notes.filter((n) => n.fine !== undefined);
  if (withFine.length < 8) return notes;
  // Song tuning: circular mean of how far fine pitches sit from the nearest semitone.
  let sx = 0;
  let sy = 0;
  for (const n of withFine) {
    const a = 2 * Math.PI * (n.fine! - Math.round(n.fine!));
    sx += Math.cos(a) * n.dur;
    sy += Math.sin(a) * n.dur;
  }
  const tuning = Math.atan2(sy, sx) / (2 * Math.PI);
  const meant = pitchMeant(withFine, tuning);
  const out = notes.map((n) => ({ ...n }));
  let start = 0;
  while (start < out.length) {
    let end = start + 1;
    while (end < out.length && out[end].t - (out[end - 1].t + out[end - 1].dur) < 0.8) end++;
    const idx = Array.from({ length: end - start }, (_, k) => start + k).filter((i) => out[i].fine !== undefined);
    const sorted = [...idx].sort((a, b) => out[a].fine! - out[b].fine!);
    for (const group of pitchGroups(sorted, (i) => out[i].fine!)) {
      const vals = group.map((i) => out[i].fine!);
      const midi = meant(vals[vals.length >> 1] - tuning);
      for (const i of group) out[i].midi = midi;
    }
    start = end;
  }
  return out;
}

/** Intervals (semitones) at which overtones of a lower note appear: octaves, twelfths, the 17th. */
const OVERTONES = new Set([12, 19, 24, 28, 31, 36]);

/**
 * Drops pitches that are overtones of a lower struck pitch. Distortion and octave effects make
 * overtones as loud as real notes, which would turn a two-note power chord into a "five-note chord".
 * The lowest pitch and anything not explained by a lower one stay.
 */
export function pruneOvertones(pitches: number[]): number[] {
  const sorted = [...new Set(pitches)].sort((a, b) => a - b);
  return sorted.filter((p, i) => !sorted.slice(0, i).some((q) => OVERTONES.has(p - q)));
}

/**
 * Chord or single note from the pitches struck at one attack. Power chords (root with a fifth or
 * fourth) count as chords, like a guitarist plays and a charter writes them.
 */
function voicing(pitches: number[]): { top: number; chord?: number[] } {
  const kept = pruneOvertones(pitches);
  const top = kept[kept.length - 1];
  const pcs = new Set(kept.map((m) => m % 12));
  if (pcs.size < 2) return { top };
  const span = top - kept[0];
  const power = kept.length === 2 && (span === 5 || span === 7);
  if (kept.length >= 3 || power) return { top, chord: kept.slice(-6) };
  return { top };
}

/**
 * Strums that barely change the sound (sustained, distorted chords re-struck on every eighth note).
 * Only at eighth-note grid positions where the instrument is playing: a small dip-and-recovery
 * in the flux close to the grid counts there, where it would be noise anywhere else.
 */
function gridStrums(sound: Band, sr: number, env: Envelope, beats: number[], heard: Attack[], notes: PitchedNote[]): Attack[] {
  const { flux, filtered } = sound;
  const fps = sr / HOP;
  const out: Attack[] = [];
  for (let i = 0; i + 1 < beats.length; i++) {
    for (const frac of [0, 0.5]) {
      const g = beats[i] + frac * (beats[i + 1] - beats[i]);
      if (heard.some((h) => Math.abs(h.t - g) < 0.07)) continue;
      if (level(env, g - 0.1, g + 0.1) < 0.25) continue;
      // Strongest flux frame near the grid point, compared with its surroundings.
      const c = Math.round(g * fps);
      let best = -1;
      for (let f = c - 2; f <= c + 2; f++) if (f > 0 && f < flux.length && (best < 0 || flux[f] > flux[best])) best = f;
      if (best < 0) continue;
      let around = 0;
      let n = 0;
      for (let f = best - 6; f <= best + 6; f++) {
        if (f < 0 || f >= flux.length || Math.abs(f - best) < 2) continue;
        around += flux[f];
        n++;
      }
      if (flux[best] < (around / Math.max(1, n)) * GRID_STRUM_RATIO) continue;
      const t = refineOnset(filtered, sr, best / fps, 0.03, 0.05);
      // The end of a chord makes such a bump too: then no pitch starts there, and less sound follows.
      if (struckAt(notes, t).length || isOnset(env, t, 0.25)) out.push({ t, strength: 0.5 });
    }
  }
  return out;
}

/** How much a near-grid flux peak must stand out from its neighbourhood to count as a strum. */
const GRID_STRUM_RATIO = 1.5;

/**
 * Attack times for an instrument stem: audible jumps in the sound, plus quieter strums on the
 * eighth-note grid (re-strummed distorted chords barely change the sound level).
 */
function instrumentAttacks(signal: Float32Array, sr: number, env: Envelope, notes: PitchedNote[], beats?: number[]): Attack[] {
  const sound = band(signal, sr, 150, 8000);
  const heard = attacks(signal, sr, 150, 8000, 0.08, sound).filter((a) => isOnset(env, a.t, 0.1));
  if (beats && beats.length > 1) heard.push(...gridStrums(sound, sr, env, beats, heard, notes));
  heard.sort((a, b) => a.t - b.t);
  const out = heard;
  return out.filter((a, i) => i === 0 || a.t - out[i - 1].t >= MIN_IOI);
}

/**
 * Instrument line: one note per attack. Several pitches struck together become a chord (melody on
 * top, overtones removed); a lone note keeps its pitch. Attacks without a newly struck pitch (pad
 * swells, noise) produce nothing.
 */
export function leadLineFromStem({ signal, sr, notes, beats, mixLoudness }: StemInput): PitchedNote[] {
  const env = envelope(signal, sr, mixLoudness);
  const pitched = notes.filter((n) => n.strength >= 0.2 && n.midi >= 45);
  const out: PitchedNote[] = [];
  const hits = instrumentAttacks(signal, sr, env, pitched, beats);
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    const next = hits[i + 1]?.t ?? h.t + 2;
    const struck = struckAt(pitched, h.t);
    const prev = out[out.length - 1];
    let top: number;
    let chord: number[] | undefined;
    let longest: number;
    if (struck.length) {
      const loud = Math.max(...struck.map((n) => n.strength));
      const voice = struck.filter((n) => n.strength >= loud * 0.5);
      const pitches = voice.map((n) => n.midi);
      // Strumming the same chord again often re-triggers only some strings in the transcription;
      // the rest of the chord is still ringing and belongs to this strum too.
      if (prev?.chord && h.t - (prev.t + prev.dur) < 0.15 && pitches.every((m) => prev.chord!.includes(m))) {
        for (const n of soundingAt(pitched, h.t + 0.05)) if (prev.chord.includes(n.midi)) pitches.push(n.midi);
      }
      // A lone root with its fifth (or fourth) still ringing from just before is a power chord.
      if (new Set(pitches).size === 1) {
        const root = pitches[0];
        for (const n of soundingAt(pitched, h.t + 0.05)) {
          const iv = Math.abs(n.midi - root);
          if (n.t >= h.t - 0.5 && n.strength >= 0.4 && (iv === 5 || iv === 7)) pitches.push(n.midi);
        }
      }
      ({ top, chord } = voicing(pitches));
      longest = Math.max(h.t + 0.1, ...voice.map((n) => n.t + n.dur));
    } else if (
      prev &&
      h.t - (prev.t + prev.dur) < 0.15 &&
      soundingAt(pitched, h.t + 0.05).some((n) => (prev.chord ?? [prev.midi]).includes(n.midi))
    ) {
      // A re-strum: no new pitch, the previous chord still ringing. Same chord again.
      top = prev.midi;
      chord = prev.chord;
      longest = Math.max(h.t + 0.1, ...soundingAt(pitched, h.t + 0.05).map((n) => n.t + n.dur));
    } else continue;
    const end = Math.min(next - 0.02, longest + 0.05, fadeEnd(env, h.t, next, 0.35));
    if (end - h.t < 0.05) continue;
    out.push({ t: h.t, dur: end - h.t, midi: top, strength: Math.min(1, 0.4 + h.strength * 0.6), ...(chord ? { chord } : {}) });
  }
  return out;
}

/**
 * How long after a bass attack (s) its transcribed pitch may start. On electric and picked bass the
 * transcription starts within a few hundredths of a second of the attack; on 808 and sub-bass most
 * notes start 0.13 to 0.27 s late (measured on separated bass stems).
 */
const BASS_LAG = 0.3;

/** Bass line: one note per audible attack in the bass stem, lowest struck pitch, in the octave it is played in. */
export function bassLineFromStem({ signal, sr, notes, mixLoudness }: StemInput): PitchedNote[] {
  const env = envelope(signal, sr, mixLoudness);
  const low = notes.filter((n) => n.strength >= 0.12);
  const hits = attacks(signal, sr, 30, 400, 0.1).filter((a) => isOnset(env, a.t, 0.12));
  const raw: PitchedNote[] = [];
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    const next = hits[i + 1]?.t ?? h.t + 2;
    const struck = low.filter((n) => n.t >= h.t - 0.06 && n.t <= h.t + 0.1);
    // Sub-bass (808s, synth bass) is recognised late: the transcribed note can start a fifth of a
    // second after the attack is heard. A note starting that late, before the next attack, is this one.
    const late = struck.length ? [] : low.filter((n) => n.t > h.t + 0.1 && n.t <= Math.min(h.t + BASS_LAG, next - 0.03));
    const first = late.length ? Math.min(...late.map((n) => n.t)) : 0;
    const pool = struck.length ? struck : late.length ? late.filter((n) => n.t - first < 0.05) : soundingAt(low, h.t + 0.05);
    if (!pool.length) continue;
    const lowest = pool.reduce((m, n) => (n.midi < m.midi ? n : m));
    const end = Math.min(next - 0.02, fadeEnd(env, h.t, next, 0.3));
    if (end - h.t < 0.05) continue;
    raw.push({ t: h.t, dur: end - h.t, midi: lowest.midi, strength: Math.min(1, 0.4 + h.strength * 0.6) });
  }
  return withoutBassOvertones(raw, signal, sr);
}

/** Overtones the transcriber takes for the note itself, in semitones above it: the octave, the twelfth, two octaves. */
const BASS_OVERTONES = [12, 19, 24];
/** A lower note is really there when it sounds no more than this many dB below what was named. */
const BASS_AUDIBLE = 12;
/** Seconds of a note that are listened to: two waves of the lowest string and more. */
const BASS_LISTEN = 0.19;

/** How loud a pitch is just after `t` (dB), taken as the loudest within half a semitone of it. */
function pitchLevel(signal: Float32Array, sr: number, t: number, midi: number): number {
  const from = Math.max(0, Math.floor(t * sr));
  const n = Math.min(signal.length - from, Math.floor(BASS_LISTEN * sr));
  let best = 1e-9;
  for (const off of [-0.5, -0.25, 0, 0.25, 0.5]) {
    const w = (2 * Math.PI * 440 * 2 ** ((midi + off - 69) / 12)) / sr;
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i++) {
      const x = signal[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
      re += x * Math.cos(w * i);
      im += x * Math.sin(w * i);
    }
    best = Math.max(best, Math.hypot(re, im) / Math.max(1, n));
  }
  return 20 * Math.log10(best);
}

/**
 * Bass notes named by an overtone, put back on the note played. A bright bass can sound louder an
 * octave (or a twelfth) up than on the note itself, and then that is what gets transcribed. The note
 * below counts only when it is one the bass plays elsewhere in the song and can be heard here; every
 * other note stays where it is, so octave jumps that are really played are charted as jumps, and a
 * riff has the same pitches each time it comes back.
 */
export function withoutBassOvertones(notes: PitchedNote[], signal: Float32Array, sr: number): PitchedNote[] {
  const times = new Map<number, number>();
  for (const n of notes) times.set(n.midi, (times.get(n.midi) ?? 0) + 1);
  const below = notes.map((n) => {
    const played = BASS_OVERTONES.map((up) => n.midi - up).filter((m) => (times.get(m) ?? 0) >= 2);
    if (!played.length) return undefined;
    const named = pitchLevel(signal, sr, n.t, n.midi);
    return played.find((m) => pitchLevel(signal, sr, n.t, m) >= named - BASS_AUDIBLE);
  });
  // Where most of the notes named alike are the lower one, all of them are: the same string struck a
  // little brighter does not jump an octave.
  const settled = new Map<number, number>();
  for (const [midi, count] of times) {
    const lower = below.filter((m, i): m is number => notes[i].midi === midi && m !== undefined);
    if (lower.length > count / 2) settled.set(midi, lower.sort((a, b) => a - b)[lower.length >> 1]);
  }
  return notes.map((n, i) => ({ ...n, midi: settled.get(n.midi) ?? below[i] ?? n.midi }));
}
