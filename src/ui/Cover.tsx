import { memo } from 'react';
import { coverArt } from './coverArt';
import { useObjectUrl } from './useObjectUrl';

/** Cover art, or for songs without one, a picture of cut-paper shapes made from the title. */
export function Cover({ blob, title, className = '' }: { blob?: Blob; title: string; className?: string }) {
  const url = useObjectUrl(blob);
  if (url) return <img className={`cover ${className}`} src={url} alt="" draggable={false} />;
  return (
    <div className={`cover generated ${className}`} aria-hidden>
      <PaperCover title={title} />
    </div>
  );
}

const PaperCover = memo(function PaperCover({ title }: { title: string }) {
  const { colors, shapes, flip } = coverArt(title);
  return (
    <svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice">
      <rect width="200" height="200" fill={colors[0]} />
      <g transform={flip ? 'matrix(-1 0 0 1 200 0)' : undefined}>
        {shapes.map(({ d, color, band }, i) => (
          <path key={i} d={d} fill={band ? 'none' : colors[color]} stroke={band ? colors[color] : undefined} strokeWidth={band} />
        ))}
      </g>
    </svg>
  );
});
