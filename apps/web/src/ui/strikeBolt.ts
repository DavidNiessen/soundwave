/**
 * A Showdown Strike over the page: a bolt flies from who struck to whom it hits, and the one hit is
 * shaken as it lands. It is drawn once and gone, in a layer that takes no input.
 */
export const BOLT_MS = 360;

type Spot = Element | { x: number; y: number };
const middle = (s: Spot) => {
  if (!(s instanceof Element)) return s;
  const r = s.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** Throws a bolt in `layer`; `hit` is shaken when it lands. With reduced motion only the landing shows. */
export function throwBolt(layer: HTMLElement, from: Spot, to: Spot, hit?: Element | null) {
  if (document.documentElement.dataset.motion === 'reduced') return flash(hit);
  const home = layer.getBoundingClientRect();
  const a = middle(from);
  const b = middle(to);
  const turn = `rotate(${Math.atan2(b.y - a.y, b.x - a.x)}rad)`;
  const at = (p: { x: number; y: number }) => `translate(${p.x - home.left}px, ${p.y - home.top}px) ${turn}`;
  const el = document.createElement('span');
  el.className = 'strike-bolt';
  layer.append(el);
  const run = el.animate(
    [
      { transform: `${at(a)} scaleX(0.3)`, opacity: 0 },
      { opacity: 1, offset: 0.2 },
      { opacity: 1, offset: 0.85 },
      { transform: `${at(b)} scaleX(1)`, opacity: 0 },
    ],
    { duration: BOLT_MS, easing: 'cubic-bezier(0.77, 0, 0.175, 1)' },
  );
  const over = () => el.remove();
  run.oncancel = over;
  run.onfinish = () => {
    over();
    shake(hit);
  };
}

function flash(el?: Element | null) {
  el?.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 300, easing: 'ease' });
}
function shake(el?: Element | null) {
  flash(el);
  el?.animate(
    [0, -9, 7, -4, 2, 0].map((x) => ({ translate: `${x}px 0` })),
    { duration: 340, easing: 'ease-out' },
  );
}
