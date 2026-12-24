/**
 * Which song time plays at which time of the audio context, through changes of speed. Every change
 * is kept until playback starts afresh: the sound reaches the ears a moment after it leaves the
 * context, so what is heard now can still belong to the speed before.
 */
export class SongClock {
  private parts: { at: number; song: number; rate: number }[] = [{ at: 0, song: 0, rate: 1 }];

  /** Playback starts afresh: song time `song` plays at context time `at`. */
  start(at: number, song: number, rate: number) {
    this.parts = [{ at, song, rate }];
  }

  /** From context time `at` on, later than every change before it, the song plays at `rate`. */
  change(at: number, rate: number) {
    this.parts.push({ at, song: this.songAt(at), rate });
  }

  songAt(at: number): number {
    const p = this.parts.findLast((x) => x.at <= at) ?? this.parts[0];
    return p.song + (at - p.at) * p.rate;
  }

  contextAt(song: number): number {
    const p = this.parts.findLast((x) => x.song <= song) ?? this.parts[0];
    return p.at + (song - p.song) / p.rate;
  }
}
