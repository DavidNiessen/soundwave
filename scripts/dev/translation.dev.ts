/**
 * How well a song becomes notes, on synthesized songs whose notes are known (tests/singer.ts), and
 * where what goes wrong comes from:
 *
 *   pnpm exec vitest run --config vitest.dev.config.ts translation
 *
 * Every song is analyzed twice: from its own clean stems, and from the stems the game's model
 * separates its mix into. What is wrong with clean stems is the translation's doing; what is worse
 * with separated ones, the separation's. Then the charts are compared with what was sung.
 *
 *   STEMS=clean pnpm exec vitest run --config vitest.dev.config.ts translation   # the first half, in a minute
 *
 * The stem model does not take the synthesized voice for a singer and puts it with the instruments,
 * so of the separated songs only the bass and drums tell something. For vocals, use real ones:
 *
 *   SONG=my-song pnpm exec vitest run --config vitest.dev.config.ts translation
 *
 * takes local-audio/my-song.44k.f32 (stereo float32 at 44.1 kHz, such as `ffmpeg -i song.flac -ac 2
 * -ar 44100 -f f32le local-audio/my-song.44k.f32`; half a minute is enough) and saves its
 * analysis as local-audio/my-song.hybrid.json, which the `metrics` harness reports on.
 *
 * The separated stems are kept in local-audio/translation/ (separating takes a minute or so a song).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { analyzeSignal } from '../../src/analysis/pipeline';
import type { Beats } from '../../src/analysis/beat/track';
import { resample } from '../../src/analysis/pitch/voiceModel';
import { MODEL_RATE, MODEL_STEMS } from '../../src/analysis/separation/separate';
import { ANALYSIS_SAMPLE_RATE as SR, type AnalysisResult, type StemName } from '../../src/analysis/types';
import { generateAll } from '../../src/chart/generator';
import type { Difficulty } from '../../src/chart/types';
import { playSong, writeSong, type SingOptions, type Song } from '../../tests/singer';
import { beatsIn, hear, stemsOf } from './models';

const audio = join(process.cwd(), 'local-audio');
const dir = join(audio, 'translation');
const SONGS: { name: string; seed: number; low: number; bpm: number; voice: SingOptions }[] = [
  { name: 'low', seed: 1, low: 50, bpm: 96, voice: { seed: 3 } },
  { name: 'high', seed: 2, low: 62, bpm: 122, voice: { seed: 8, tuning: 0.3 } },
  { name: 'loose', seed: 5, low: 57, bpm: 108, voice: { seed: 12, vibrato: 0.8, slide: 0.13, tuning: -0.2 } },
];
type Stems = Record<StemName, Float32Array>;

const toAnalysis = (x: Float32Array) => resample(x, MODEL_RATE, SR);
const floats = (path: string) => new Float32Array(new Uint8Array(readFileSync(path)).buffer);

/** The song's stems at the analysis rate, separated once and kept. */
async function separated(name: string, left: Float32Array, right = left): Promise<Stems> {
  mkdirSync(dir, { recursive: true });
  const path = (s: string) => join(dir, `${name}.${s}.f32`);
  if (!MODEL_STEMS.every((s) => existsSync(path(s))))
    (await stemsOf(left, right)).forEach((x, i) => writeFileSync(path(MODEL_STEMS[i]), new Uint8Array(toAnalysis(x).buffer)));
  return Object.fromEntries(MODEL_STEMS.map((s) => [s, floats(path(s))])) as Stems;
}

/** The analysis as the game makes it, from the song's mix and stems. */
const analyze = async (mix: Float32Array, stems: Stems, beats: Beats) =>
  analyzeSignal(mix, {
    lines: { bass: [], lead: [], vocals: [] },
    drumSignal: stems.drums,
    stems,
    stemNotes: await hear(stems),
    beatTracker: async () => beats,
  });

const pct = (x: number, y: number) => (y ? `${Math.round((100 * x) / y)}%`.padStart(4) : '   -');

/** Notes matched by their start (within 80 ms): how many, and how many of those at the right pitch. */
function compare(truth: { t: number; midi: number }[], found: { t: number; midi: number }[]) {
  const pairs: [number, number][] = [];
  const used = new Set<number>();
  truth.forEach((n, i) => {
    let best = -1;
    found.forEach((f, j) => {
      if (!used.has(j) && Math.abs(f.t - n.t) < 0.08 && (best < 0 || Math.abs(f.t - n.t) < Math.abs(found[best].t - n.t))) best = j;
    });
    if (best >= 0) {
      used.add(best);
      pairs.push([i, best]);
    }
  });
  // The charts only read how pitches lie to each other: a whole line an octave (or, sung off the
  // tuning, a semitone) away is right.
  const shifts = pairs.map(([i, j]) => found[j].midi - truth[i].midi).sort((a, b) => a - b);
  const right = shifts.filter((x) => x === shifts[shifts.length >> 1]).length;
  return `missed ${pct(truth.length - pairs.length, truth.length)} extra ${pct(found.length - pairs.length, found.length)} right pitch ${pct(right, pairs.length)}`;
}

/** Whether the lanes tell the sung melody: moves the right way, and a pitch that stays put. */
function lanes(a: AnalysisResult, song: Song, d: Difficulty): string {
  const notes = generateAll(a, 'vocals', 'song')[d].notes;
  const sung = (t: number) => song.vocals.find((n) => Math.abs(n.t - t) < 0.1);
  let [moves, right, wrong, stays, still, home, all] = [0, 0, 0, 0, 0, 0, 0];
  const seen = new Map<number, number[]>();
  notes.forEach((n, i) => {
    const s = sung(n.t);
    if (!s) return;
    seen.set(s.midi, [...(seen.get(s.midi) ?? []), n.lane]);
    const p = notes[i - 1] && sung(notes[i - 1].t);
    if (!p || n.t - notes[i - 1].t > 1.5) return;
    const dl = Math.sign(n.lane - notes[i - 1].lane);
    const dm = Math.sign(s.midi - p.midi);
    if (dm) {
      moves++;
      if (dl === dm) right++;
      if (dl === -dm) wrong++;
    } else {
      stays++;
      if (!dl) still++;
    }
  });
  for (const list of seen.values()) {
    all += list.length;
    home += Math.max(...[0, 1, 2, 3, 4].map((l) => list.filter((x) => x === l).length));
  }
  return `${d}: ${notes.length} notes, melody moves shown ${pct(right, moves)} (backwards ${pct(wrong, moves)}), repeated pitch stays ${pct(still, stays)}, pitch in its usual lane ${pct(home, all)}`;
}

it.runIf(process.env.SONG)('a real song', async () => {
  const song = process.env.SONG!;
  const both = floats(join(audio, `${song}.44k.f32`));
  const [left, right] = [0, 1].map((c) => Float32Array.from({ length: both.length >> 1 }, (_, i) => both[2 * i + c]));
  const mix = toAnalysis(left.map((x, i) => (x + right[i]) / 2));
  const a = await analyze(mix, await separated(song, left, right), await beatsIn(mix));
  writeFileSync(join(audio, `${song}.hybrid.json`), JSON.stringify(a));
  console.log(`${song}: ${a.vocals.length} sung notes, ${a.bass.length} bass, ${a.lead.length} lead, ${a.drums.length} drum hits`);
});

it.skipIf(process.env.SONG)('synthesized songs', async () => {
  mkdirSync(dir, { recursive: true });
  const out: string[] = [];
  for (const s of SONGS) {
    const song = writeSong(s.seed, s.low, s.bpm);
    const full = playSong(song, MODEL_RATE, s.voice);
    const mix = full.drums.map((_, i) => 0.6 * (full.drums[i] + full.bass[i] + full.other[i] + full.vocals[i]));
    const clean = Object.fromEntries(Object.entries(full).map(([k, x]) => [k, toAnalysis(x.map((v) => v * 0.6))])) as Stems;
    const kinds: [string, Stems][] = [['clean', clean]];
    if (process.env.STEMS !== 'clean') kinds.push(['separated', await separated(s.name, mix)]);
    for (const [kind, stems] of kinds) {
      const a = await analyze(toAnalysis(mix), stems, song);
      out.push(
        `${s.name} ${kind}`,
        `  vocals ${compare(song.vocals, a.vocals)}`,
        `  bass   ${compare(song.bass, a.bass)}`,
        `  lead   ${compare(
          song.lead.map((n) => ({ t: n.t, midi: n.pitches[n.pitches.length - 1] })),
          a.lead,
        )}`,
        `  kicks  ${compare(
          song.kicks.map((t) => ({ t, midi: 0 })),
          a.drums.filter((d) => d.kind === 'kick').map((d) => ({ t: d.t, midi: 0 })),
        )}`,
        `  snares ${compare(
          song.snares.map((t) => ({ t, midi: 0 })),
          a.drums.filter((d) => d.kind === 'snare').map((d) => ({ t: d.t, midi: 0 })),
        )}`,
        ...(['expert', 'medium'] as const).map((d) => `  ${lanes(a, song, d)}`),
      );
    }
  }
  writeFileSync(join(dir, 'report.txt'), out.join('\n'));
  console.log(out.join('\n'));
});
