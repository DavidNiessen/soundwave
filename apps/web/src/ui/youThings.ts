/**
 * What can be changed about the player on the You tab, part by part: the things a label points at
 * (YouRoom.tsx), where its label stands, and which of the part's four places for a sticker are on it.
 */
import type { Part } from '@soundwave/core/chart/types';

export type ThingId = 'who' | 'top' | 'finish' | 'bottom';

export interface Thing {
  id: ThingId;
  label: string;
  /** How far down the room its label stands, in percent, and on which side of the player. */
  at: number;
  side: 'l' | 'r';
  /** The places for stickers on it (the numbers of SPOTS). */
  spots: readonly number[];
  /** The place its label pictures while it has no sticker, if not the first (-1: the drummer's leg, see closeFrame). */
  shows?: number;
}

/** What the places are at each part, in the order of tools/stage/players/find_spots.mjs. */
export const SPOTS: Record<Part, readonly string[]> = {
  vocals: ['Chest', 'Left arm', 'Right arm', 'Leg'],
  lead: ['Guitar, high', 'Guitar, low', 'Top', 'Leg'],
  bass: ['Bass, high', 'Bass, low', 'Top', 'Leg'],
  drums: ['Kick drum', 'Tom', 'Floor tom', 'Top'],
};

const who: Thing = { id: 'who', label: 'Character', at: 12, side: 'l', spots: [] };
const strings = (label: string): readonly Thing[] => [
  who,
  { id: 'top', label: 'Top', at: 30, side: 'r', spots: [2] },
  { id: 'finish', label, at: 50, side: 'l', spots: [0, 1], shows: 1 },
  { id: 'bottom', label: 'Bottom', at: 72, side: 'r', spots: [3] },
];

/** From the head down. A microphone has no finish to colour. */
export const THINGS: Record<Part, readonly Thing[]> = {
  vocals: [
    who,
    { id: 'top', label: 'Top', at: 40, side: 'r', spots: [0, 1, 2] },
    { id: 'bottom', label: 'Bottom', at: 72, side: 'r', spots: [3] },
  ],
  lead: strings('Guitar'),
  bass: strings('Bass'),
  drums: [
    who,
    { id: 'top', label: 'Top', at: 34, side: 'r', spots: [3] },
    { id: 'finish', label: 'Drums', at: 62, side: 'l', spots: [0, 1, 2], shows: 1 },
    // Behind the drums there is nowhere on the legs for a sticker to show.
    { id: 'bottom', label: 'Bottom', at: 74, side: 'r', spots: [], shows: -1 },
  ],
};

/** The thing a place for a sticker is on. */
export const thingWith = (part: Part, spot: number) => THINGS[part].find((t) => t.spots.includes(spot))!;
