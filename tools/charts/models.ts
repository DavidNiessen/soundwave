/** The game's models opened in Node, for the dev harnesses (the game itself opens them in its workers). */
import { join } from 'node:path';
import * as ort from 'onnxruntime-web';
import { MELS } from '@soundwave/analysis/beat/spectrogram';
import { beatsAndBars, WINDOW, type Beats } from '@soundwave/analysis/beat/track';
import { transcribeOnnx } from '@soundwave/analysis/pitch/basicPitchOnnx';
import { voicePitch } from '@soundwave/analysis/pitch/voiceModel';
import { separate } from '@soundwave/analysis/separation/separate';
import { BINS, FRAMES, SEGMENT } from '@soundwave/analysis/separation/stft';
import { ANALYSIS_SAMPLE_RATE, type PitchContour, type StemNotes } from '@soundwave/analysis/types';

ort.env.logLevel = 'error';
const open = (...path: string[]) => ort.InferenceSession.create(join(import.meta.dirname, '../..', ...path));

/** The pitch of a vocal stem at the analysis rate. */
export async function voiceIn(stem: Float32Array): Promise<PitchContour> {
  const session = await open('apps', 'web', 'public', 'models', 'swift-f0', 'swift-f0.onnx');
  const contour = await voicePitch(ort, session, stem, ANALYSIS_SAMPLE_RATE);
  await session.release();
  return contour;
}

/** What the game hears in the pitched stems. */
export async function hear(stems: { bass: Float32Array; vocals: Float32Array; other: Float32Array }): Promise<StemNotes> {
  const vocals = await voiceIn(stems.vocals);
  const session = await open('apps', 'web', 'public', 'models', 'basic-pitch', 'nmp.onnx');
  const bass = (await transcribeOnnx(ort, session, stems.bass)).notes;
  const other = (await transcribeOnnx(ort, session, stems.other)).notes;
  await session.release();
  return { bass, vocals, other };
}

/** The song's beats and bars, from the mix at the analysis rate. */
export async function beatsIn(mix: Float32Array): Promise<Beats> {
  const session = await open('apps', 'web', 'public', 'models', 'beat-this', 'small0.onnx');
  const found = await beatsAndBars(
    mix,
    {
      async run(spect) {
        const out = await session.run({ spect: new ort.Tensor('float32', spect, [1, WINDOW, MELS]) });
        return { beat: out.beat.data as Float32Array, downbeat: out.downbeat.data as Float32Array };
      },
    },
    () => {},
  );
  await session.release();
  return found;
}

/** The four stems of a song at 44.1 kHz (in the order of MODEL_STEMS), which takes about as long as the song. */
export async function stemsOf(left: Float32Array, right: Float32Array): Promise<Float32Array[]> {
  const session = await open('models', 'htdemucs', 'htdemucs-v2.onnx');
  const stems = await separate(left, right, {
    async run(x, xt) {
      const out = await session.run({
        x: new ort.Tensor('float32', x, [1, 4, BINS, FRAMES]),
        xt: new ort.Tensor('float32', xt, [1, 2, SEGMENT]),
      });
      return { x: out.x_out.data as Float32Array, xt: out.xt_out.data as Float32Array };
    },
  });
  await session.release();
  return stems;
}
