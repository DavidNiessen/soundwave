import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as ort from 'onnxruntime-web/webgpu';
import { describe, expect, it } from 'vitest';
import { vocalLineFromStem } from '@soundwave/analysis/pitch/stemLines';
import { resample, voicePitch } from '@soundwave/analysis/pitch/voiceModel';
import { midiHz, playSong, writeSong } from '@soundwave/analysis/testing/singer';

const SR = 22050;

describe('resample', () => {
  it('keeps a tone the new rate can hold and takes out one it cannot', () => {
    const tone = (hz: number) => Float32Array.from({ length: SR }, (_, i) => Math.sin((2 * Math.PI * hz * i) / SR));
    const kept = resample(tone(1000), SR, 16000);
    expect(kept).toHaveLength(16000);
    for (let i = 100; i < 15900; i += 97) expect(kept[i]).toBeCloseTo(Math.sin((2 * Math.PI * 1000 * i) / 16000), 2);
    const gone = resample(tone(10500), SR, 16000).slice(100, 15900);
    expect(Math.max(...gone)).toBeLessThan(0.02);
  });
});

// The runtime's build the game runs, which knows fewer operators than the one for Node: a model can
// open there and not in the game. In Node it has to be handed its files.
const runtime = join(import.meta.dirname, '..', 'node_modules', 'onnxruntime-web', 'dist', 'ort-wasm-simd-threaded.asyncify');
ort.env.wasm.wasmPaths = { mjs: pathToFileURL(`${runtime}.mjs`).href };
ort.env.wasm.wasmBinary = readFileSync(`${runtime}.wasm`);
ort.env.wasm.numThreads = 1;

/** The singing pitch model itself, as the game ships it. */
describe('the singing model', async () => {
  const model = await ort.InferenceSession.create(
    readFileSync(join(import.meta.dirname, '..', 'public', 'models', 'swift-f0', 'swift-f0.onnx')),
    {
      executionProviders: ['wasm'],
    },
  );

  it('gives the pitch of a tone, and none in silence, over more than one window', async () => {
    // 34 s: silent but for a tone from 1 s to 2 s and another across the seam of two windows.
    const signal = new Float32Array(34 * SR);
    for (const [from, to, midi] of [
      [1, 2, 57],
      [29, 31, 64],
    ])
      for (let i = from * SR; i < to * SR; i++)
        for (let h = 1; h < 6; h++) signal[i] += (0.2 / h) * Math.sin((2 * Math.PI * h * midiHz(midi) * i) / SR);
    const c = await voicePitch(ort, model, signal, SR);
    const at = (t: number) => Math.round(t / c.hop);
    for (const t of [1.2, 1.5, 1.8]) expect(c.midi[at(t)]).toBeCloseTo(57, 0);
    for (let t = 29.2; t < 30.9; t += 0.1) {
      expect(c.confidence[at(t)]).toBeGreaterThan(0.5);
      expect(Math.abs(c.midi[at(t)] - 64)).toBeLessThan(0.3);
    }
    for (const t of [0.5, 10, 33]) expect(c.confidence[at(t)]).toBe(0);
  });

  it.each([
    { name: 'a low voice', seed: 1, low: 50, voice: {} },
    { name: 'a high one singing off concert pitch', seed: 2, low: 62, voice: { tuning: 0.3 } },
    { name: 'a loose one with wide vibrato', seed: 5, low: 57, voice: { vibrato: 0.8, slide: 0.13 } },
  ])('finds every note of a song, and no others: $name', async ({ seed, low, voice }) => {
    const song = writeSong(seed, low, 104, 8);
    const stem = playSong(song, SR, voice).vocals;
    const line = vocalLineFromStem({ signal: stem, sr: SR, contour: await voicePitch(ort, model, stem, SR) });
    expect(line).toHaveLength(song.vocals.length);
    const off = line[0].midi - song.vocals[0].midi;
    line.forEach((n, i) => {
      expect(Math.abs(n.t - song.vocals[i].t)).toBeLessThan(0.08);
      expect(n.midi - song.vocals[i].midi).toBe(off);
    });
  });
});
