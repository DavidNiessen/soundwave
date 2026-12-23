/** What a Versus lobby says about the set: who took each song, how everyone stands, and the whole of it in a line. */
import { picksPerPlayer, type PartyState } from '@soundwave/core/net/protocol';

type Played = Pick<PartyState, 'results'>;

export interface Total {
  id: string;
  name: string;
  score: number;
  songs: number;
}

/** The whole set: every player's songs added up, the best first. */
export function totalsOf(party: Played): Total[] {
  const totals = new Map<string, Total>();
  for (const r of party.results)
    for (const l of r.lines) {
      const t = totals.get(l.id) ?? { id: l.id, name: l.name, score: 0, songs: 0 };
      if (l.result) {
        t.score += l.result.score;
        t.songs++;
      }
      totals.set(l.id, t);
    }
  return [...totals.values()].sort((a, b) => b.score - a.score);
}

/** Who took song `i`, in words; null while it has not been played. */
export function tookSong(party: Played, i: number, me: string): string | null {
  const played = party.results.find((r) => r.songIndex === i);
  if (!played) return null;
  const done = played.lines.filter((l) => l.result).sort((a, b) => b.result!.score - a.result!.score);
  if (!done.length) return 'Nobody finished it';
  return done[0].id === me ? 'You took it' : `${done[0].name} took it`;
}

/** Players who still have songs to put in, with everyone picking. */
const stillPicking = (party: PartyState) =>
  party.everyonePicks ? party.members.filter((m) => m.connected && (m.picks?.length ?? 0) < picksPerPlayer(party.members.length)) : [];

/** The set in a line: what it takes to win, or once songs were played, what is next and who leads. */
export function versusLead(party: PartyState, me: string, next: number): string {
  const players = party.members.filter((m) => m.connected).length;
  const songs = party.set.length;
  const totals = totalsOf(party).filter((t) => t.songs > 0);
  if (totals.length) {
    const [first, second] = totals;
    const you = first.id === me;
    const by = second ? first.score - second.score : 0;
    if (party.set.every((_, i) => party.results.some((r) => r.songIndex === i)))
      return second && !by
        ? 'The set ended level on points. Ready up to play it again.'
        : `${you ? 'You' : first.name} took the set${by ? ` by ${by.toLocaleString()}` : ''}. Ready up to play it again.`;
    const leads = !second ? '' : by ? ` ${you ? 'You lead' : `${first.name} leads`} by ${by.toLocaleString()}.` : ' It is level on points.';
    return `Song ${next + 1} of ${songs} is next: ${party.set[next].title}.${leads}`;
  }
  if (players < 2) return 'Friends join with the code. It takes two to start.';
  const picking = stillPicking(party);
  if (picking.length)
    return picking.length === 1
      ? picking[0].id === me
        ? 'Everyone else has picked. Your turn.'
        : `${picking[0].name} is still picking.`
      : `${picking.length} players are still picking.`;
  if (songs === 1) return `${players} players, one song. The best score wins.`;
  return `${players} players${songs ? `, ${songs} songs` : ''}. The best score takes each song, the highest total takes the set.`;
}

/** How the players beside this one fill their space: columns, and whether there is room for a figure on each. */
export const rowGrid = (others: number) => ({ cols: others <= 1 ? 1 : others <= 7 ? 2 : 3, figures: others <= 3 });

/**
 * The order the songs' panels stand in, by index. Up to eight stand in one row, in the set's order. More
 * go in two rows beside the big one, so that comes first and the songs already played go to the end.
 */
export function panelOrder(songs: number, big: number, played: (i: number) => boolean): { order: number[]; grid: boolean } {
  const all = Array.from({ length: songs }, (_, i) => i);
  if (songs <= 8) return { order: all, grid: false };
  const rest = all.filter((i) => i !== big);
  return { order: [big, ...rest.filter((i) => !played(i)), ...rest.filter(played)], grid: true };
}
