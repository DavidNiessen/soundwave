import { useLayoutEffect, useRef } from 'react';
import { posterTitle } from './posterTitle';

interface Props {
  title: string;
  /** Known artist: left out of the title when it repeats it. */
  artist?: string;
  /** Most lines it may take. */
  lines?: number;
  /** Smallest it may get, as a share of the size its class gives it. */
  min?: number;
  as?: 'h1' | 'h2' | 'h3' | 'span';
  className?: string;
}

/**
 * A big title that always leaves room for what stands around it: at the size its class gives it when
 * it fits its lines, smaller when it is long or holds a word wider than its poster, and cut off with
 * an ellipsis only at the smallest size (its full name is then in the tooltip).
 */
export function FitTitle({ title, artist, lines = 2, min = 0.45, as: Tag = 'h2', className = '' }: Props) {
  const ref = useRef<HTMLHeadingElement>(null);
  // A file's name may go on to the next line after an underscore, a dot or a slash.
  const text = posterTitle(title, artist).replace(/([_./])(?=[\p{L}\p{N}]{2})/gu, '$1\u200b');
  useLayoutEffect(() => {
    const el = ref.current!;
    const fit = () => {
      el.classList.remove('cut');
      el.style.fontSize = '';
      const full = parseFloat(getComputedStyle(el).fontSize);
      for (let k = 1; k >= min; k -= 0.05) {
        if (k < 1) el.style.fontSize = `${full * k}px`;
        const line = parseFloat(getComputedStyle(el).lineHeight);
        // Half a line of slack: letters reach out of a line this tight.
        if (el.scrollHeight < line * (lines + 0.5) && el.scrollWidth <= el.clientWidth + 1) return;
      }
      el.classList.add('cut');
    };
    fit();
    // The poster's width changes with the window, the interface size and the text beside it.
    let width = el.parentElement!.clientWidth;
    const watch = new ResizeObserver(() => {
      const w = el.parentElement?.clientWidth ?? width;
      if (w !== width) {
        width = w;
        fit();
      }
    });
    watch.observe(el.parentElement!);
    let live = true;
    void document.fonts?.ready.then(() => live && fit());
    return () => {
      live = false;
      watch.disconnect();
    };
  }, [text, lines, min]);
  return (
    <Tag ref={ref} className={`fit-title ${className}`} style={{ ['--lines' as string]: lines }} title={title}>
      {text}
    </Tag>
  );
}
