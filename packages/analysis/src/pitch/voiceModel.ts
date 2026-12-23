import type * as Ort from 'onnxruntime-web';
import type { PitchContour } from '../types.ts';

/**
 * SwiftF0 (Lars Nieradzik, MIT) on ONNX Runtime: the pitch of one voice, 62.5 times a second, with
 * how sure it is that there is one (apps/web/public/models/swift-f0, made by
 * tools/analysis/prepare_voice_model.py). Unlike Basic Pitch, which looks for any number of notes at
 * once and answers in semitones, it follows a single voice through its slides and vibrato; which
 * notes were meant is decided afterwards (see singing.ts).
 */
const RATE = 16000;
const HOP = 256;
/** Frames the model takes at once (30 s and what it needs to see around them). */
const WINDOW = 1896;
/** Frames at a window's start and end that the model answers without seeing all it looks at. */
const BEFORE = 11;
const AFTER = 10;
const KEPT = WINDOW - BEFORE - AFTER;
/**
 * Frames that peak below this are silent. The model was never shown digital silence and hears
 * random pitches in it (the same limit as SwiftF0's own code).
 */
const SILENCE = 1e-3;
/** The level a stem's loudest sample is brought to: the model does not level what it hears. */
const PEAK = 0.5;

/** A signal at another rate, through a windowed sinc that keeps out what the new rate cannot hold. */
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  const step = from / to;
  // The cut-off, as a share of the source's rate, a little below half the lower of the two.
  const cut = 0.47 * Math.min(1, to / from);
  const reach = 16;
  const out = new Float32Array(Math.floor(x.length / step));
  // The filter at each of the positions between two samples it is ever asked for.
  const phases = new Map<number, Float32Array>();
  const taps = (frac: number) => {
    const key = Math.round(frac * 1e6);
    let h = phases.get(key);
    if (!h) {
      h = Float32Array.from({ length: 2 * reach }, (_, k) => {
        const d = k - reach + 1 - frac;
        const sinc = Math.abs(d) < 1e-9 ? 2 * cut : Math.sin(2 * Math.PI * cut * d) / (Math.PI * d);
        return sinc * (0.5 + 0.5 * Math.cos((Math.PI * d) / (reach + 1)));
      });
      phases.set(key, h);
    }
    return h;
  };
  for (let i = 0; i < out.length; i++) {
    const at = i * step;
    const base = Math.floor(at + 1e-9);
    const h = taps(Math.max(0, at - base));
    let sum = 0;
    for (let k = 0; k < h.length; k++) {
      const s = base + k - reach + 1;
      if (s >= 0 && s < x.length) sum += x[s] * h[k];
    }
    out[i] = sum;
  }
  return out;
}

/** The pitch of the voice in `signal` (mono, at `rate`), frame by frame. */
export async function voicePitch(
  ort: typeof Ort,
  session: Ort.InferenceSession,
  signal: Float32Array,
  rate: number,
): Promise<PitchContour> {
  const x = resample(signal, rate, RATE);
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  const frames = Math.floor(x.length / HOP);
  const midi = new Float32Array(frames);
  const confidence = new Float32Array(frames);
  if (peak > 0) for (let i = 0; i < x.length; i++) x[i] *= PEAK / peak;

  for (let first = 0; first < frames; first += KEPT) {
    const audio = new Float32Array(WINDOW * HOP);
    const from = (first - BEFORE) * HOP;
    audio.set(x.subarray(Math.max(0, from), from + audio.length), Math.max(0, -from));
    const out = await session.run({ audio: new ort.Tensor('float32', audio, [1, audio.length]) });
    const hz = (await out.pitch.getData()) as Float32Array;
    const sure = (await out.confidence.getData()) as Float32Array;
    for (let f = first; f < Math.min(frames, first + KEPT); f++) {
      const w = f - first + BEFORE;
      let loudest = 0;
      for (let i = f * HOP; i < (f + 1) * HOP; i++) loudest = Math.max(loudest, Math.abs(x[i]));
      midi[f] = 69 + 12 * Math.log2(hz[w] / 440);
      confidence[f] = loudest < SILENCE ? 0 : sure[w];
    }
    out.pitch.dispose();
    out.confidence.dispose();
  }
  return { hop: HOP / RATE, midi, confidence };
}
