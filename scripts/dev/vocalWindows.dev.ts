/**
 * Where does the vocal line put notes? Per window: vocal stem loudness, how much of it has
 * a sung pitch, and our vocal notes (dev tooling for spotting notes without singing).
 *
 *   SONG=my-song pnpm vitest run --config vitest.dev.config.ts vocalWindows
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { resample } from '../../src/analysis/pitch/voiceModel';
import { ANALYSIS_SAMPLE_RATE, type AnalysisResult } from '../../src/analysis/types';
import { voiceIn } from './models';

const song = process.env.SONG ?? 'my-song';
const dir = join(process.cwd(), 'local-audio');
const WIN = Number(process.env.WIN ?? 2);

function wavMono(path: string): { x: Float32Array; sr: number } {
  const b = readFileSync(path);
  const ch = b.readUInt16LE(22);
  const sr = b.readUInt32LE(24);
  let at = 12;
  while (b.toString('ascii', at, at + 4) !== 'data') at += 8 + b.readUInt32LE(at + 4);
  const n = b.readUInt32LE(at + 4) / 2 / ch;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < ch; c++) s += b.readInt16LE(at + 8 + (i * ch + c) * 2);
    x[i] = s / ch / 32768;
  }
  return { x, sr };
}

it(`vocal windows ${song}`, async () => {
  const a = JSON.parse(readFileSync(join(dir, `${song}.hybrid.json`), 'utf8')) as AnalysisResult;
  const { x, sr } = wavMono(join(dir, `${song}.ml.vocals.wav`));
  const voice = await voiceIn(sr === ANALYSIS_SAMPLE_RATE ? x : resample(x, sr, ANALYSIS_SAMPLE_RATE));
  const rms: number[] = [];
  for (let t = 0; t < a.duration; t += WIN) {
    let s = 0;
    const i0 = Math.floor(t * sr);
    const i1 = Math.min(x.length, Math.floor((t + WIN) * sr));
    for (let i = i0; i < i1; i++) s += x[i] * x[i];
    rms.push(Math.sqrt(s / Math.max(1, i1 - i0)));
  }
  const ref = [...rms].sort((p, q) => p - q)[Math.floor(rms.length * 0.95)];
  const prev = process.env.PREV ? (JSON.parse(readFileSync(join(dir, process.env.PREV), 'utf8')) as AnalysisResult).vocals : undefined;
  const out = ['t     vocalLvl voicedSec ours' + (prev ? ' prev' : '')];
  rms.forEach((r, k) => {
    const t0 = k * WIN;
    const t1 = t0 + WIN;
    const vs = voice.confidence.slice(Math.round(t0 / voice.hop), Math.round(t1 / voice.hop)).filter((c) => c >= 0.5).length * voice.hop;
    const ours = a.vocals.filter((n) => n.t >= t0 && n.t < t1).length;
    const p = prev?.filter((n) => n.t >= t0 && n.t < t1).length;
    out.push(
      `${t0.toFixed(0).padStart(4)}  ${(r / ref).toFixed(2).padStart(6)}  ${vs.toFixed(2).padStart(6)}  ${String(ours).padStart(4)}${prev ? String(p).padStart(5) : ''}`,
    );
  });
  writeFileSync(join(dir, `${song}.vocal-windows.txt`), out.join('\n'));
});
