import { useEffect, useState } from 'react';
import { analysisManager, type AnalysisStatus } from '../analysis/manager';
import { chartRating } from '../game/chartRating';
import type { Pick } from '../game/setlist';
import { PART_LABEL, DIFFICULTY_LABEL } from './icons';
import { useNear } from './MatchArt';

export function ChartMeter({ value, label = 'Chart difficulty' }: { value: number | null | undefined; label?: string }) {
  const description = label + (value === undefined ? ', loading' : value === null ? ', unavailable' : ', ' + value + ' out of 10');
  return (
    <span className="chart-meter" role="img" aria-label={description} title={description}>
      <span aria-hidden>
        {Array.from({ length: 10 }, (_, i) => (
          <i key={i} data-filled={i < (value ?? 0)} />
        ))}
      </span>
      <b>{value === undefined ? '…' : value === null ? '—' : value + '/10'}</b>
    </span>
  );
}

// Status objects are replaced on edits and reanalysis. Keep only the numbers for browsing.
const ratings = new WeakMap<AnalysisStatus, Map<string, number | null>>();
export function SongRating({
  id,
  status,
  part,
  difficulty,
  compact = false,
}: { id: string; status: AnalysisStatus; compact?: boolean } & Pick) {
  const [ref, near] = useNear<HTMLSpanElement>();
  const [, refresh] = useState(0);
  const key = [id, part, difficulty].join(':');
  const value = status.thin?.includes(part) ? null : ratings.get(status)?.get(key);
  useEffect(() => {
    if (!near || value !== undefined || status.state !== 'ready') return;
    let cancelled = false;
    const load = () => {
      if (cancelled) return;
      void analysisManager
        .chart(id, part, difficulty, false)
        .catch(() => undefined)
        .then((chart) => {
          if (cancelled) return;
          const cache = ratings.get(status) ?? new Map<string, number | null>();
          cache.set(key, chart ? chartRating(chart) : null);
          ratings.set(status, cache);
          refresh((n) => n + 1);
        });
    };
    const idle = compact && typeof requestIdleCallback === 'function' ? requestIdleCallback(load, { timeout: 600 }) : undefined;
    const timer = idle === undefined ? setTimeout(load, 0) : undefined;
    return () => {
      cancelled = true;
      if (idle !== undefined) cancelIdleCallback(idle);
      clearTimeout(timer);
    };
  }, [id, part, difficulty, near, value, status, key, compact]);
  const label = PART_LABEL[part] + ' · ' + DIFFICULTY_LABEL[difficulty];
  return (
    <span ref={ref} id={compact ? 'rating-' + id : undefined} className={compact ? 'card-rating' : 'part-rating'}>
      {compact && <span>{label}</span>}
      <ChartMeter value={value} label={label + ' difficulty'} />
    </span>
  );
}
