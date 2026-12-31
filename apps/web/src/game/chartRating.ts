import type { Chart } from '@soundwave/core/chart/types';

/** Base chart only. Empty parts have no rating, even on a playable song. */
export function chartRating(chart: Chart): number | null {
  const { notes, duration } = chart;
  if (!notes.length) return null;
  const windows = new Map<number, number>();
  let total = 0;
  let previous: number[] = [];
  let last = -Infinity;
  for (let i = 0; i < notes.length;) {
    const t = notes[i].t;
    const lanes: number[] = [];
    let releases = 0;
    while (i < notes.length && notes[i].t === t) {
      const note = notes[i++];
      lanes.push(note.lane);
      if (note.release) releases++;
    }
    const gap = t - last;
    const jump = gap < 0.4 && lanes.some((l) => previous.every((p) => Math.abs(p - l) >= 2));
    const effort = (1 + 0.65 * (lanes.length - 1) + (jump ? 0.27 : 0) + 0.2 * releases + (gap < 0.18 ? 0.3 : 0)) / 4;
    const bin = Math.floor(t / 4);
    windows.set(bin, (windows.get(bin) ?? 0) + effort);
    total += effort;
    previous = lanes;
    last = t;
  }
  // Include rests in the mean, but give demanding passages a voice even in sparse songs.
  const count = Math.max(Math.ceil(duration / 4), Math.floor(last / 4) + 1);
  const busiest = Math.ceil(count / 10);
  const sorted = [...windows.values()].sort((a, b) => b - a);
  const burst = sorted.slice(0, busiest).reduce((a, b) => a + b, 0) / busiest;
  const effort = (0.55 * total) / count + 0.3 * burst + 0.15 * sorted[0];
  return Math.min(10, Math.max(1, Math.round(1.65 * effort)));
}
