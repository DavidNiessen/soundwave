import { useCallback, useRef } from 'react';

/** How far the art moves towards the pointer, px. */
const REACH = 10;

/**
 * The art on a row of cards leans a little towards the mouse, with some weight to it: decoration,
 * so never with reduced motion or on a touchscreen. The returned ref goes on the row; `what`
 * names the art inside its cards. It uses the `translate` property, so transforms in the stylesheet stay free.
 */
export function useLean(what: string) {
  const off = useRef<(() => void) | null>(null);
  return useCallback(
    (row: HTMLElement | null) => {
      off.current?.();
      off.current = null;
      if (!row) return;
      let raf = 0;
      let [x, y, tx, ty] = [0, 0, 0, 0];
      const tick = () => {
        x += (tx - x) * 0.12;
        y += (ty - y) * 0.12;
        const rest = Math.abs(tx - x) + Math.abs(ty - y) < 0.05;
        const at = rest && !tx && !ty ? '' : `${x.toFixed(2)}px ${y.toFixed(2)}px`;
        for (const el of row.querySelectorAll<HTMLElement>(what)) el.style.translate = at;
        raf = rest ? 0 : requestAnimationFrame(tick);
      };
      const go = () => (raf ||= requestAnimationFrame(tick));
      const move = (e: PointerEvent) => {
        if (e.pointerType !== 'mouse' || document.documentElement.dataset.motion === 'reduced') return;
        const r = row.getBoundingClientRect();
        tx = ((e.clientX - r.left) / r.width - 0.5) * 2 * REACH;
        ty = ((e.clientY - r.top) / r.height - 0.5) * REACH;
        go();
      };
      const leave = () => {
        tx = ty = 0;
        go();
      };
      row.addEventListener('pointermove', move);
      row.addEventListener('pointerleave', leave);
      off.current = () => {
        cancelAnimationFrame(raf);
        row.removeEventListener('pointermove', move);
        row.removeEventListener('pointerleave', leave);
      };
    },
    [what],
  );
}
