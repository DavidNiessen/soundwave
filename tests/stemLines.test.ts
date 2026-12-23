import { describe, expect, it } from 'vitest';
import { sungNotes } from '../src/analysis/pitch/singing';
import {
  bassLineFromStem,
  leadLineFromStem,
  loudness,
  pruneOvertones,
  stabilizePitches,
  vocalLineFromStem,
} from '../src/analysis/pitch/stemLines';
import type { PitchContour, PitchedNote } from '../src/analysis/types';
import { midiHz, random, sing } from './singer';

describe('pruneOvertones', () => {
  it('reduces a distorted power chord to root and fifth', () => {
    // A2 + E3 power chord heard with octave and twelfth overtones (A3, E4, A4) and a 17th (C#5).
    expect(pruneOvertones([45, 52, 57, 64, 69, 73])).toEqual([45, 52]);
  });
  it('keeps real chord tones', () => {
    expect(pruneOvertones([55, 59, 62])).toEqual([55, 59, 62]);
  });
});

const SR = 22050;

/** The pitch the model would follow in what is sung: `pitch` gives it (or nothing) at each time. */
function contourOf(seconds: number, pitch: (t: number) => number | undefined): PitchContour {
  const hop = 0.016;
  const n = Math.floor(seconds / hop);
  const midi = new Float32Array(n).fill(48);
  const confidence = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    const m = pitch(f * hop);
    if (m === undefined) continue;
    midi[f] = m;
    confidence[f] = 0.95;
  }
  return { hop, midi, confidence };
}

describe('vocalLineFromStem', () => {
  // Four sung syllables with vibrato, one breath (noise, no pitch) in between.
  const syllables = [
    { t: 1.0, dur: 0.45, midi: 62 },
    { t: 1.6, dur: 0.45, midi: 62 },
    { t: 2.2, dur: 0.8, midi: 65 },
    { t: 3.4, dur: 0.45, midi: 60 },
  ];
  const signal = sing(syllables, SR, 5 * SR);
  const noise = random(3);
  for (let i = 0; i < 0.25 * SR; i++) signal[Math.floor(3.05 * SR) + i] += 0.03 * (noise() * 2 - 1); // breath
  const wavering = (s: number) => 0.6 * Math.sin(2 * Math.PI * 5.6 * s);
  const contour = contourOf(5, (t) => {
    const s = syllables.find((n) => t >= n.t && t < n.t + n.dur);
    return s && s.midi + wavering(t - s.t);
  });

  it('gives one note per syllable, however much the voice wavers', () => {
    const line = vocalLineFromStem({ signal, sr: SR, contour });
    expect(line.map((n) => n.midi)).toEqual([62, 62, 65, 60]);
    line.forEach((n, i) => expect(Math.abs(n.t - syllables[i].t)).toBeLessThan(0.03));
    expect(line[2].dur).toBeGreaterThan(0.7);
  });

  it('takes the slide into a note as its beginning, not as a note', () => {
    // Up from a fifth below in 0.12 s, then held.
    const held = contourOf(2, (t) => (t < 0.5 || t > 1.4 ? undefined : t < 0.62 ? 60 + ((t - 0.5) / 0.12) * 7 : 67));
    const notes = sungNotes(sing([{ t: 0.5, dur: 0.9, midi: 67 }], SR, 2 * SR), SR, held, 0);
    expect(notes).toHaveLength(1);
    expect(notes[0].fine).toBeCloseTo(67, 1);
    expect(notes[0].t).toBeLessThan(0.55);
  });

  it('follows a run over several pitches on one vowel', () => {
    const run = [67, 65, 64, 62].map((midi, i) => ({ t: 0.5 + i * 0.2, dur: 0.2, midi, legato: i > 0 }));
    const at = (t: number) => run.find((n) => t >= n.t && t < n.t + n.dur)?.midi;
    const notes = sungNotes(sing(run, SR, 2 * SR), SR, contourOf(2, at), 0);
    expect(notes.map((n) => Math.round(n.fine))).toEqual([67, 65, 64, 62]);
  });

  it('gives rapped syllables, which hold no pitch, the pitch they pass through', () => {
    // Eight short bursts that fall by a fourth each, starting on 57 or 60.
    const starts = Array.from({ length: 8 }, (_, i) => ({ t: 0.5 + i * 0.25, dur: 0.12, midi: i % 2 ? 60 : 57 }));
    const said = contourOf(3, (t) => {
      const s = starts.find((n) => t >= n.t && t < n.t + n.dur);
      return s && s.midi + 2.5 - ((t - s.t) / s.dur) * 5;
    });
    const line = vocalLineFromStem({ signal: sing(starts, SR, 3 * SR), sr: SR, contour: said });
    expect(line).toHaveLength(8);
    line.forEach((n, i) => expect(Math.abs(n.midi - starts[i].midi)).toBeLessThanOrEqual(1));
  });

  it('finds nothing in a stem all but silent next to the song (an instrumental)', () => {
    // The separation leaves a thousandth of the song's level in the vocal stem of a song without a
    // singer. Judged by its own loud parts, that residue looks like singing; next to the song, not.
    const residue = signal.map((x) => x * 0.001);
    expect(vocalLineFromStem({ signal: residue, sr: SR, contour }).length).toBeGreaterThan(0);
    expect(vocalLineFromStem({ signal: residue, sr: SR, contour, mixLoudness: loudness(signal) })).toEqual([]);
    // A real vocal at the song's level is unaffected.
    expect(vocalLineFromStem({ signal, sr: SR, contour, mixLoudness: loudness(signal) }).length).toBe(4);
  });
});

describe('stabilizePitches', () => {
  const sung = (fine: number[], gap = 0.25) =>
    fine.map((f, i): PitchedNote => ({ t: i * gap, dur: 0.2, midi: Math.round(f), strength: 0.8, bend: 0.2, fine: f }));

  it('makes a held note read either side of a semitone one pitch', () => {
    const out = stabilizePitches(sung([64.42, 64.55, 64.47, 64.58, 64.44, 64.53, 64.5, 64.46]));
    expect(new Set(out.map((n) => n.midi)).size).toBe(1);
  });

  it('keeps a melody whose slides fill the gaps between its steps moving', () => {
    // A long phrase climbing C, D, E, F with slides that put a note every ~0.4 semitone between them:
    // chained, every note would be within half a semitone of the next and the phrase one pitch.
    const fine = [60, 60.05, 60.4, 60.8, 61.2, 61.6, 62, 62.05, 62.4, 62.8, 63.2, 63.6, 64, 64.05, 64.5, 65, 65.02];
    const out = stabilizePitches(sung(fine));
    const pitches = out.map((n) => n.midi);
    expect(new Set(pitches).size).toBeGreaterThanOrEqual(4);
    expect(pitches[0]).toBe(60);
    expect(pitches[pitches.length - 1]).toBe(65);
    // Still never going down while the melody goes up.
    pitches.slice(1).forEach((m, i) => expect(m).toBeGreaterThanOrEqual(pitches[i]));
  });

  it('reads a pitch between two notes as the one the singer sings elsewhere', () => {
    // A tune on C, D and E, and then alone a note nearer to C sharp than to D.
    const tune = sung([60, 62, 64, 62, 60, 62, 64, 62, 60, 64]);
    const off: PitchedNote = { t: 5, dur: 0.2, midi: 61, strength: 0.8, bend: 0.2, fine: 61.45 };
    expect(stabilizePitches([...tune, off]).at(-1)!.midi).toBe(62);
    // One sung clearly between them stays: it is a note the melody visits.
    expect(stabilizePitches([...tune, { ...off, fine: 61.1 }]).at(-1)!.midi).toBe(61);
  });
});

describe('the octave of a bass note', () => {
  /** Notes half a second apart, each with the levels given for its first and second harmonic. */
  const play = (notes: { midi: number; levels: [number, number] }[]) => {
    const signal = new Float32Array(Math.ceil((notes.length * 0.5 + 0.5) * SR));
    notes.forEach(({ midi, levels }, k) => {
      for (let i = 0; i < 0.45 * SR; i++) {
        const t = i / SR;
        const w = 2 * Math.PI * midiHz(midi) * t;
        signal[Math.floor((0.2 + k * 0.5) * SR) + i] +=
          Math.min(1, t * 200) * Math.exp(-3 * t) * (levels[0] * Math.sin(w) + levels[1] * Math.sin(2 * w));
      }
    });
    return signal;
  };
  const named = (midis: number[]): PitchedNote[] => midis.map((midi, k) => ({ t: 0.2 + k * 0.5, dur: 0.4, midi, strength: 0.8 }));

  it('keeps a riff on root, fifth and octave as it is played, each time it comes back', () => {
    const riff = [38, 38, 45, 50, 38, 38, 45, 50, 43, 43, 50, 55, 38, 38, 45, 50];
    const signal = play(riff.map((midi) => ({ midi, levels: [0.4, 0.1] })));
    expect(bassLineFromStem({ signal, sr: SR, notes: named(riff) }).map((n) => n.midi)).toEqual(riff);
  });

  it('puts a note named by its octave back where it can be heard', () => {
    // The third A is played brighter, and was transcribed an octave up.
    const signal = play([0, 1, 2, 3].map((k) => ({ midi: 33, levels: k === 2 ? [0.2, 0.4] : [0.4, 0.1] })));
    expect(bassLineFromStem({ signal, sr: SR, notes: named([33, 33, 45, 33]) }).map((n) => n.midi)).toEqual([33, 33, 33, 33]);
  });
});

describe('leadLineFromStem', () => {
  it('does not strum again where a chord ends', () => {
    // Chords that stop just before the eighth after them, where the grid would allow a quiet strum.
    const spb = 0.5;
    const beats = Array.from({ length: 13 }, (_, b) => 0.5 + b * spb);
    const struck = beats.slice(0, 12).filter((_, b) => b % 2 === 0);
    const signal = new Float32Array(8 * SR);
    const notes: PitchedNote[] = [];
    for (const t of struck)
      for (const midi of [57, 60, 64]) {
        notes.push({ t, dur: 0.27, midi, strength: 0.8 });
        for (let i = 0; i < 0.27 * SR; i++) {
          const s = i / SR;
          signal[Math.floor(t * SR) + i] +=
            0.1 * Math.min(1, s * 300) * Math.min(1, (0.27 - s) * 400) * Math.sin(2 * Math.PI * midiHz(midi) * s);
        }
      }
    expect(leadLineFromStem({ signal, sr: SR, notes, beats })).toHaveLength(struck.length);
  });
});

describe('bassLineFromStem', () => {
  // A sub-bass (808-style) at A1 struck on every beat at 90 BPM: a sharp start and a long decay.
  const spb = 60 / 90;
  const hits = Array.from({ length: 12 }, (_, i) => 0.5 + i * spb);
  const signal = new Float32Array(Math.ceil((hits[hits.length - 1] + 1) * SR));
  for (const h of hits) {
    for (let i = 0; i < spb * 0.95 * SR; i++) {
      const t = i / SR;
      signal[Math.floor(h * SR) + i] += 0.8 * Math.min(1, t * 400) * Math.exp(-2 * t) * Math.sin(2 * Math.PI * midiHz(33) * t);
    }
  }

  it('finds the notes of a sub-bass the transcription recognises late', () => {
    // The transcriber names each note a fifth of a second after it is heard, as it does for 808s.
    const notes: PitchedNote[] = hits.map((h) => ({ t: h + 0.2, dur: 0.4, midi: 33, strength: 0.6 }));
    const line = bassLineFromStem({ signal, sr: SR, notes });
    expect(line.length).toBeGreaterThanOrEqual(hits.length - 1);
    for (const n of line) {
      expect(n.midi % 12).toBe(33 % 12);
      // Timed by the attack heard, not by the late transcription.
      expect(Math.min(...hits.map((h) => Math.abs(h - n.t)))).toBeLessThan(0.04);
    }
  });

  it('takes a pitch named on time over a later one', () => {
    const notes: PitchedNote[] = hits.flatMap((h) => [
      { t: h + 0.01, dur: 0.4, midi: 33, strength: 0.6 },
      { t: h + 0.2, dur: 0.2, midi: 38, strength: 0.6 },
    ]);
    expect(new Set(bassLineFromStem({ signal, sr: SR, notes }).map((n) => n.midi % 12))).toEqual(new Set([33 % 12]));
  });
});
