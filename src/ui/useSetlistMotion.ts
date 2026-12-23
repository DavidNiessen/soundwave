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
    if (before.ids === setlist) return;
    // A song taken out again while its cover is on the way: there is nowhere left to land.
    for (const ghost of document.querySelectorAll<HTMLElement>('.flying-cover')) if (!setlist.includes(ghost.dataset.song!)) ghost.remove();
    if (reduced()) return;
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

/** Where a slot shows its cover from, top to bottom, when it is cut to a band (as in styles.css). */
const BAND = 0.38;

/**
 * A copy of the card's cover flies to the slot's and lands exactly on it, cut to the same band; only
 * then does the slot show its own. Until then the slot is marked `data-landing`: a mark on the slot,
 * not on its cover, which is drawn anew as its picture is read.
 */
function fly(id: string, slot: HTMLElement) {
  const card = document.querySelector<HTMLElement>(`.song-item[data-preview="${CSS.escape(id)}"] .cover`);
  const cover = slot.querySelector<HTMLElement>('.cover');
  if (!card || !cover) return;
  const a = card.getBoundingClientRect();
  const b = cover.getBoundingClientRect();
  // A list that is scrolled or folded away (a phone's) has nowhere on screen to fly to.
  const seen = (r: DOMRect) => r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  if (!seen(a) || !seen(b)) return;
  // The copy is the whole square the slot shows a band of (a drawn cover shows its middle).
  const size = Math.max(b.width, b.height);
  const above = (size - b.height) * (card.classList.contains('generated') ? 0.5 : BAND);
  const left = b.left - (size - b.width) / 2;
  const top = b.top - above;
  const ghost = card.cloneNode(true) as HTMLElement;
  ghost.className = `${ghost.className} flying-cover`;
  ghost.style.cssText += `;left:${left}px;top:${top}px;width:${size}px;height:${size}px`;
  ghost.dataset.song = id;
  document.body.append(ghost);
  slot.dataset.landing = '';
  const start = `translate(${a.left + a.width / 2 - left - size / 2}px, ${a.top + a.height / 2 - top - size / 2}px) scale(${a.width / size})`;
  const side = (size - b.width) / 2;
  const flight = ghost.animate(
    [
      { transform: start, clipPath: 'inset(0px 0px 0px 0px round 10px)' },
      {
        transform: 'none',
        clipPath: `inset(${above}px ${side}px ${size - b.height - above}px ${side}px round ${getComputedStyle(cover).borderRadius})`,
      },
    ],
    { duration: 380, easing: EASE, fill: 'forwards' },
  );
  const landed = () => {
    delete slot.dataset.landing;
    ghost.remove();
  };
  flight.finished.then(landed, landed);
}
