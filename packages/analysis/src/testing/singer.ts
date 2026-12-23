/**
 * A synthesized singer and band whose every note is known, for tests and the dev harnesses: no
 * recording may be in the repository, and none comes with a list of what was sung.
 *
 * The voice does what makes singing hard to read: it scoops into notes, slides between them, wavers
 * around a held one, drifts off the tuning, runs over several pitches on one vowel, and starts
 * syllables with consonants (a hiss without a pitch, or a hum that only dips) at changing loudness.
 */

export interface SungNote {
  t: number;
  dur: number;
  midi: number;
  /** Sung on the vowel of the note before it, without a new consonant. */
  legato?: boolean;
}

export const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** Repeatable noise and choices. */
export function random(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Formants (Hz, relative level) of five vowels. */
const VOWELS: [number, number][][] = [
  [[730, 1], [1090, 0.5], [2440, 0.12]],
  [[530, 1], [1840, 0.35], [2480, 0.2]],
  [[300, 1], [2290, 0.2], [3010, 0.15]],
  [[570, 1], [840, 0.6], [2410, 0.08]],
  [[320, 1], [870, 0.35], [2240, 0.06]],
]; // prettier-ignore

export interface SingOptions {
  seed?: number;
  /** How far the voice wavers on held notes, in semitones either way. */
  vibrato?: number;
  /** Seconds the pitch takes to move from one note to the next. */
  slide?: number;
  /** Semitones the whole performance is off concert pitch. */
  tuning?: number;
}

/** The notes sung: `length` samples at `sr`. */
export function sing(notes: SungNote[], sr: number, length: number, o: SingOptions = {}): Float32Array {
  const { seed = 5, vibrato = 0.45, slide = 0.07, tuning = 0 } = o;
  const rnd = random(seed);
  const out = new Float32Array(length);
  let phase = 0;
  let vowel = VOWELS[0];
  let drift = 0;
  let hiss = 0;
  notes.forEach((n, k) => {
    const before = notes[k - 1];
    const after = notes[k + 1];
    const joined = !!n.legato && !!before;
    const leads = !!after?.legato;
    if (!joined) vowel = VOWELS[Math.floor(rnd() * VOWELS.length)];
    const consonant = joined ? 'none' : rnd() < 0.45 ? 'hiss' : rnd() < 0.6 ? 'hum' : 'none';
    const loud = 0.16 + 0.1 * rnd();
    // Where the pitch comes from: the note before when it runs into this one, else a scoop from below.
    const from = joined ? before.midi : n.midi - 0.4 - 1.2 * rnd();
    const flat = (rnd() - 0.5) * 0.3;
    const a = Math.floor(n.t * sr);
    const end = Math.floor((n.t + n.dur) * sr);
    if (consonant === 'hiss') {
      const len = Math.floor((0.04 + 0.05 * rnd()) * sr);
      for (let i = 0; i < len; i++) {
        const w = rnd() * 2 - 1;
        const at = a - len + i;
        if (at >= 0 && at < length) out[at] += (w - hiss) * 0.06 * Math.sin((Math.PI * i) / len);
        hiss = w;
      }
    }
    for (let i = a; i < end && i < length; i++) {
      const s = (i - a) / sr;
      const left = (end - i) / sr;
      drift += (rnd() - 0.5) * 0.004 - drift * 0.0002;
      const move = Math.exp(-s / (slide / 2.5));
      const wave = vibrato * Math.min(1, Math.max(0, s - 0.2) * 4) * Math.sin(2 * Math.PI * 5.6 * s);
      const f = midiHz(n.midi + tuning + flat + (from - n.midi) * move + wave + drift);
      phase += (2 * Math.PI * f) / sr;
      let v = 0;
      for (let h = 1; h * f < 4500; h++) {
        let level = 0;
        for (const [hz, g] of vowel) level += g / (1 + ((h * f - hz) / 110) ** 2);
        v += ((level + 0.05) / Math.sqrt(h)) * Math.sin(h * phase);
      }
      const rise = joined ? 1 : consonant === 'hum' ? 0.35 + 0.65 * Math.min(1, s / 0.05) : Math.min(1, s / 0.03);
      const fall = leads ? 1 : Math.min(1, left / 0.05);
      out[i] += loud * v * rise * fall + (rnd() - 0.5) * 0.004 * rise * fall;
    }
  });
  return out;
}

export interface Song {
  bpm: number;
  beats: number[];
  downbeats: number[];
  duration: number;
  vocals: SungNote[];
  bass: SungNote[];
  /** Struck chords and single notes of the instrument. */
  lead: { t: number; dur: number; pitches: number[] }[];
  kicks: number[];
  snares: number[];
}

/** Rhythms of one sung bar in beats: [start, length, runs on from the note before]. */
const RHYTHMS: [number, number, boolean?][][] = [
  [[0, 0.5], [0.5, 0.5], [1, 0.5], [1.5, 0.5], [2, 1.6]],
  [[0, 1], [1, 0.5], [1.5, 0.5, true], [2, 0.5], [2.5, 1.2]],
  [[0.5, 0.5], [1, 0.5], [1.5, 0.75], [2.25, 0.25], [2.5, 0.5], [3, 0.8]],
  [[0, 0.75], [0.75, 0.75], [1.5, 0.5], [2, 0.5, true], [2.5, 0.5, true], [3, 0.8]],
  [[0, 0.25], [0.25, 0.25], [0.5, 0.5], [1, 0.25], [1.25, 0.25], [1.5, 0.5], [2, 1.5]],
]; // prettier-ignore
const MELODIES = [
  [0, 0, 1, 2, 2, 1],
  [4, 3, 2, 1, 0, 1],
  [2, 2, 2, 4, 3, 2, 0],
  [0, 2, 4, 5, 4, 2, 4],
  [4, 4, 5, 4, 2, 2, 0],
];
const SCALE = [0, 2, 4, 5, 7, 9, 11];

/** A song of verses that come back, sung around `low` (MIDI, the tonic) with a band under it. */
export function writeSong(seed: number, low: number, bpm: number, bars = 24): Song {
  const rnd = random(seed * 7919);
  const spb = 60 / bpm;
  const at = (beat: number) => 0.6 + beat * spb;
  const degree = (d: number) => low + SCALE[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);
  const song: Song = {
    bpm,
    beats: Array.from({ length: bars * 4 + 4 }, (_, b) => at(b)),
    downbeats: Array.from({ length: bars + 1 }, (_, b) => at(b * 4)),
    duration: at(bars * 4 + 4) + 0.5,
    vocals: [],
    bass: [],
    lead: [],
    kicks: [],
    snares: [],
  };
  const phrase = Array.from({ length: 4 }, () => ({ r: Math.floor(rnd() * 5), m: Math.floor(rnd() * 5), up: Math.floor(rnd() * 3) }));
  const roots = [0, 4, 5, 3];
  const riff = [0, 2, 4, 7, 4, 2, 4, 2];
  for (let bar = 0; bar < bars; bar++) {
    const b0 = bar * 4;
    const root = roots[bar % 4];
    const rest = bar < 2 || bar % 8 === 7;
    if (!rest) {
      const p = phrase[bar % 4];
      RHYTHMS[p.r].forEach(([s, len, legato], i) => {
        const melody = MELODIES[p.m];
        song.vocals.push({ t: at(b0 + s), dur: len * spb * (legato ? 0.94 : 0.9), midi: degree(p.up + melody[i % melody.length]), ...(legato ? { legato } : {}) }); // prettier-ignore
      });
    }
    // Eighths on the root with a fifth before the bar turns.
    const low8 = 36 + ((degree(root) - 36) % 12);
    for (let e = 0; e < 8; e++) song.bass.push({ t: at(b0 + e / 2), dur: spb * 0.42, midi: e === 6 ? low8 + 7 : low8 });
    if (Math.floor(bar / 4) % 2 === 0)
      // A picked riff, then struck chords in the next four bars.
      riff.forEach((d, e) => song.lead.push({ t: at(b0 + e / 2), dur: spb * 0.48, pitches: [degree(root + d)] }));
    else
      for (const s of [0, 1.5, 2, 3.5]) song.lead.push({ t: at(b0 + s), dur: spb * 0.5, pitches: [0, 2, 4].map((d) => degree(root + d)) });
    for (const s of [0, 2, 2.5]) song.kicks.push(at(b0 + s));
    for (const s of [1, 3]) song.snares.push(at(b0 + s));
  }
  // Runs join: the note before one that runs on lasts until it.
  song.vocals.forEach((n, i) => {
    if (song.vocals[i + 1]?.legato) n.dur = song.vocals[i + 1].t - n.t;
  });
  return song;
}

/** The song played: each part on its own, mono, `sr` samples a second. */
export function playSong(song: Song, sr: number, voice: SingOptions = {}) {
  const length = Math.ceil(song.duration * sr);
  const rnd = random(11);
  const part = () => new Float32Array(length);
  const add = (x: Float32Array, t: number, dur: number, f: (s: number) => number) => {
    const a = Math.floor(t * sr);
    for (let i = 0; i < dur * sr && a + i < length; i++) x[a + i] += f(i / sr) * Math.min(1, (dur - i / sr) * 100);
  };
  const drums = part();
  for (const t of song.kicks)
    add(drums, t, 0.25, (s) => 0.7 * Math.sin(2 * Math.PI * (48 * s - 3 * Math.exp(-s * 35))) * Math.exp(-s * 14));
  for (const t of song.snares)
    add(drums, t, 0.2, (s) => ((rnd() * 2 - 1) * 0.35 + 0.25 * Math.sin(2 * Math.PI * 190 * s)) * Math.exp(-s * 22));
  let last = [0, 0];
  for (const t of song.beats)
    for (const e of [0, 0.5])
      add(drums, t + (e * 60) / song.bpm, 0.05, () => {
        // Only the top of the noise, as a closed hi-hat has.
        const w = rnd() * 2 - 1;
        const hiss = (w - 2 * last[0] + last[1]) * 0.04;
        last = [w, last[0]];
        return hiss;
      });
  const pluck = (f: number, level: number, fade: number, bright: number) => (s: number) => {
    let v = 0;
    for (let h = 1; h <= 12 && h * f < sr / 2; h++)
      v += (Math.sin(2 * Math.PI * h * f * s) / h ** bright) * Math.exp(-s * fade * (1 + h * 0.3));
    return level * v * Math.min(1, s * 300);
  };
  const bass = part();
  for (const n of song.bass) add(bass, n.t, n.dur, pluck(midiHz(n.midi), 0.28, 2, 1.4));
  const other = part();
  for (const n of song.lead)
    n.pitches.forEach((m, k) => add(other, n.t + k * 0.006, n.dur * 1.1, pluck(midiHz(m), n.pitches.length > 1 ? 0.09 : 0.14, 2.2, 1.1)));
  return { drums, bass, other, vocals: sing(song.vocals, sr, length, voice) };
}
