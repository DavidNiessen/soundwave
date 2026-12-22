import { useLayoutEffect, useRef } from 'react';

const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const reduced = () => document.documentElement.dataset.motion === 'reduced';

/**
 * How the setlist beside the library changes: a song that joins sends its cover flying from its card
 * into its slot, and when one leaves, the songs under it close the gap from where they were. Both
 * are short and over nothing that is pressed, so a run of quick presses is never held up; one that
 * comes mid-flight starts its own.
 *
 * The returned ref goes on the list of slots, whose items carry `data-slot` (the song's id).
 */
export function useSetlistMotion<T extends HTMLElement>(setlist: string[]) {
  const list = useRef<T>(null);
  const was = useRef<{ ids: string[]; at: Map<string, number> }>({ ids: setlist, at: new Map() });
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const before = was.current;
    const items = [...el.querySelectorAll<HTMLElement>('[data-slot]')];
    const at = new Map(items.map((li) => [li.dataset.slot!, li.offsetTop]));
    was.current = { ids: setlist, at };
    if (before.ids === setlist || reduced()) return;
    for (const li of items) {
      const id = li.dataset.slot!;
      const from = before.at.get(id);
      const to = at.get(id)!;
      if (from !== undefined) {
        if (from !== to) li.animate([{ transform: `translateY(${from - to}px)` }, { transform: 'none' }], { duration: 260, easing: EASE });
      } else if (!before.ids.includes(id)) fly(id, li);
    }
  }, [setlist]);
  return list;
}

/** A copy of the card's cover flies to the slot's, which shows once it has landed. */
function fly(id: string, slot: HTMLElement) {
  const card = document.querySelector<HTMLElement>(`.song-item[data-preview="${CSS.escape(id)}"] .cover`);
  const cover = slot.querySelector<HTMLElement>('.cover');
  if (!card || !cover) return;
  const a = card.getBoundingClientRect();
  const b = cover.getBoundingClientRect();
  // A list that is scrolled or folded away (a phone's) has nowhere on screen to fly to.
  const seen = (r: DOMRect) => r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  if (!seen(a) || !seen(b)) return;
  const ghost = card.cloneNode(true) as HTMLElement;
  ghost.className = `${ghost.className} flying-cover`;
  ghost.style.cssText += `;left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px`;
  document.body.append(ghost);
  const start = `translate(${a.left + a.width / 2 - b.left - b.width / 2}px, ${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${Math.min(a.width, a.height) / b.width})`;
  const flight = ghost.animate([{ transform: start }, { transform: 'none' }], { duration: 340, easing: EASE });
  cover.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 340 });
  const gone = () => ghost.remove();
  flight.finished.then(gone, gone);
}
