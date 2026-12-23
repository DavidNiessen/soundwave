/**
 * Making a replay's video frame by frame, faster than the song plays: each frame is drawn on the
 * video's own clock and handed to the browser's video encoder (WebCodecs), the song's samples go to
 * its audio encoder, and both are written into an MP4 (with mediabunny). Where the browser cannot
 * encode that way, the video is recorded as the replay plays instead (see videoExport).
 */
import type { AudioCodec, VideoCodec } from 'mediabunny';
import { AUDIO_BITRATE, browserVideoFormat, videoBitrate, videoSize, type VideoExportSettings, type VideoFormat } from './videoExport';

/**
 * A video's sound: what the encoder is asked about, and what every song is brought to. A song comes
 * at the output device's own rate (96 kHz on some), which AAC encoders refuse.
 */
const VIDEO_SOUND = { numberOfChannels: 2, sampleRate: 48000 };

/** How a video is made: frame by frame (fast), or recorded as the replay plays. */
export type VideoPlan =
  | { kind: 'frames'; ext: 'mp4'; video: VideoCodec; audio: AudioCodec | null }
  | { kind: 'live'; ext: VideoFormat['ext']; format: VideoFormat };

/** How much of a file is gathered before it is written. */
const PIECE = 8 * 1024 * 1024;

const loadMediabunny = () => import('mediabunny');

/**
 * Finds how this browser can make the video with these settings: frame by frame where it encodes
 * video (and the song, when there is music), recorded live otherwise; null when it can do neither.
 */
export async function planVideo(s: VideoExportSettings, music: boolean): Promise<VideoPlan | null> {
  try {
    if (typeof VideoEncoder === 'function' && (!music || typeof AudioEncoder === 'function')) {
      const mb = await loadMediabunny();
      const { width, height } = videoSize(s);
      const video = await mb.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], {
        width,
        height,
        bitrate: videoBitrate(s),
        frameRate: s.fps,
      });
      const audio = music ? await mb.getFirstEncodableAudioCodec(['aac', 'opus'], { ...VIDEO_SOUND, bitrate: AUDIO_BITRATE }) : null;
      if (video && (!music || audio)) return { kind: 'frames', ext: 'mp4', video, audio };
    }
  } catch {
    /* no encoder after all: recorded live below */
  }
  const format = browserVideoFormat(music);
  return format ? { kind: 'live', ext: format.ext, format } : null;
}

/**
 * A file written at positions, as an MP4 writer does (it goes back to fill in sizes once it knows
 * them), kept as pieces of a Blob so a long video never has to sit in one piece of memory.
 */
export class PatchedFile {
  private parts: { at: number; data: Blob }[] = [];
  private end = 0;

  get size() {
    return this.end;
  }

  write(at: number, bytes: Uint8Array | Blob) {
    const data = bytes instanceof Blob ? bytes : new Blob([bytes.slice()]);
    const len = data.size;
    if (at > this.end) {
      this.parts.push({ at: this.end, data: new Blob([new Uint8Array(at - this.end)]) });
      this.end = at;
    }
    if (at === this.end) {
      this.parts.push({ at, data });
      this.end += len;
      return;
    }
    // Over what is already there: the pieces it covers are cut around it.
    const out: { at: number; data: Blob }[] = [];
    let placed = false;
    for (const p of this.parts) {
      const pEnd = p.at + p.data.size;
      if (pEnd <= at || p.at >= at + len) {
        if (!placed && p.at >= at + len) {
          out.push({ at, data });
          placed = true;
        }
        out.push(p);
        continue;
      }
      if (p.at < at) out.push({ at: p.at, data: p.data.slice(0, at - p.at) });
      if (!placed) {
        out.push({ at, data });
        placed = true;
      }
      if (pEnd > at + len) out.push({ at: at + len, data: p.data.slice(at + len - p.at) });
    }
    if (!placed) out.push({ at, data });
    this.parts = out;
    this.end = Math.max(this.end, at + len);
  }

  blob(type: string): Blob {
    return new Blob(
      this.parts.map((p) => p.data),
      { type },
    );
  }
}

export interface FrameEncoder {
  /** Takes the canvas as it is now as the frame at `index`. Resolves when more can be taken. */
  frame(index: number): Promise<void>;
  /** Ends the file: once this resolves, all of it has been written. */
  finish(): Promise<void>;
  cancel(): Promise<void>;
}

/** A song's samples as they are given to the encoder: one array per channel. */
export interface SongSamples {
  channels: Float32Array[];
  sampleRate: number;
}

/** A decoded song's samples (its own arrays, not copies). */
export const songSamples = (buffer: AudioBuffer): SongSamples => ({
  channels: Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)),
  sampleRate: buffer.sampleRate,
});

/** The song as it goes into a video. */
export interface VideoSound extends SongSamples {
  /** Seconds into the video the song starts at: before it (negative) where the video starts inside the song. */
  leadIn: number;
  /** Where the video cuts the sound off (none: it plays to the song's end), and seconds of fading at each end. */
  end?: number;
  fadeIn?: number;
  fadeOut?: number;
}

/** When a video's sound is over, in the video's time. */
export const soundEnd = (a: VideoSound) =>
  Math.min(a.end ?? Number.POSITIVE_INFINITY, a.leadIn + (a.channels[0]?.length ?? 0) / a.sampleRate);

/** The sound between two times of the video, one channel's samples after the other's: silent before the song. */
export function soundPiece(a: VideoSound, from: number, to: number): Float32Array<ArrayBuffer> {
  const { channels, sampleRate: rate, leadIn, fadeIn = 0, fadeOut = 0 } = a;
  const length = Math.max(1, Math.round((to - from) * rate));
  const data = new Float32Array(length * channels.length);
  const start = Math.round((from - leadIn) * rate);
  const end = soundEnd(a);
  channels.forEach((src, c) => {
    const first = Math.max(0, -start);
    const last = Math.min(length, src.length - start);
    if (last > first) data.set(src.subarray(start + first, start + last), c * length + first);
    if (from >= fadeIn && to <= end - fadeOut) return;
    for (let i = 0; i < length; i++) {
      const t = from + i / rate;
      const level = Math.min(fadeIn ? t / fadeIn : 1, fadeOut ? (end - t) / fadeOut : 1);
      if (level < 1) data[c * length + i] *= Math.max(0, level);
    }
  });
  return data;
}

/**
 * Starts an MP4 of `canvas`'s frames at `fps`, with the song when `audio` is given. The file is
 * handed to `write` in pieces as it is made, each with where it goes (the writer comes back to fill
 * in sizes); the next frames wait for a piece to be written. Works on the page and in a worker alike.
 */
export async function startFrameEncoder(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  plan: Extract<VideoPlan, { kind: 'frames' }>,
  s: VideoExportSettings,
  audio: VideoSound | null,
  write: (at: number, data: Uint8Array) => void | Promise<void>,
): Promise<FrameEncoder> {
  const mb = await loadMediabunny();
  const writable = new WritableStream<{ type: 'write'; data: Uint8Array; position: number }>({
    write: (chunk) => write(chunk.position, chunk.data),
  });
  const output = new mb.Output({
    format: new mb.Mp4OutputFormat({ fastStart: false }),
    target: new mb.StreamTarget(writable, { chunked: true, chunkSize: PIECE }),
  });
  const video = new mb.CanvasSource(canvas, { codec: plan.video, bitrate: videoBitrate(s), keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: s.fps });
  const sound =
    audio && plan.audio ? new mb.AudioSampleSource({ codec: plan.audio, bitrate: AUDIO_BITRATE, transform: { ...VIDEO_SOUND } }) : null;
  if (sound) output.addAudioTrack(sound);
  await output.start();

  // The song goes in a second at a time, a little ahead of the frames, so the file is written with
  // sound and picture side by side: silence until `leadIn`, then the song.
  let audioUntil = 0;
  const audioEnd = audio ? soundEnd(audio) : 0;
  const feed = async (until: number) => {
    if (!sound || !audio) return;
    while (audioUntil < Math.min(until, audioEnd)) {
      const from = audioUntil;
      const to = Math.min(audioEnd, from + 1);
      audioUntil = to;
      const sample = new mb.AudioSample({
        data: soundPiece(audio, from, to),
        format: 'f32-planar',
        numberOfChannels: audio.channels.length,
        sampleRate: audio.sampleRate,
        timestamp: from,
      });
      try {
        await sound.add(sample);
      } finally {
        sample.close();
      }
    }
    if (audioUntil >= audioEnd && audioEnd > 0) sound.close();
  };

  const step = 1 / s.fps;
  return {
    async frame(index) {
      await feed(index * step + 1);
      await video.add(index * step, step);
    },
    async finish() {
      await feed(Number.POSITIVE_INFINITY);
      video.close();
      await output.finalize();
    },
    cancel: () => output.cancel(),
  };
}
