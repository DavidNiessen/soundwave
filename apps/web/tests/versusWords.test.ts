import { describe, expect, it } from 'vitest';
import { PARTY_MAX, type Member, type PartyState } from '@soundwave/core/net/protocol';
import { panelOrder, rowGrid, tookSong, totalsOf, versusLead } from '../src/ui/versusWords';

const names = ['Ada', 'Bo', 'Cy'];

/** A party of `names` whose songs went as `scores` say: a row a song, a score a player (null sat it out). */
function party(songs: number, scores: (number | null)[][] = [], more: Partial<PartyState> = {}): PartyState {
  const members = names.map((name) => ({ id: name.toLowerCase(), name, connected: true }) as Member);
  const set = Array.from({ length: songs }, (_, i) => ({ id: `s${i}`, title: `Song ${i + 1}`, artist: '', duration: 60 }));
  const results = scores.map((row, songIndex) => ({
    songIndex,
    lines: row.map((score, i) => ({ id: members[i].id, name: names[i], result: score === null ? undefined : { score } })),
  }));
  return { members, set, results, ...more } as unknown as PartyState;
}

describe("a Versus lobby's words", () => {
  it('says what wins before the first song', () => {
    expect(versusLead(party(3), 'ada', 0)).toBe('3 players, 3 songs. The best score takes each song, the highest total takes the set.');
    expect(versusLead(party(1), 'ada', 0)).toBe('3 players, one song. The best score wins.');
    const alone = party(1);
    alone.members = alone.members.slice(0, 1);
    expect(versusLead(alone, 'ada', 0)).toContain('It takes two');
  });

  it('says who still has a song to pick', () => {
    const p = party(1, [], { everyonePicks: true });
    p.members[0].picks = p.set;
    expect(versusLead(p, 'ada', 0)).toBe('2 players are still picking.');
    p.members[1].picks = p.set;
    expect(versusLead(p, 'ada', 0)).toBe('Cy is still picking.');
    expect(versusLead(p, 'cy', 0)).toContain('Your turn');
  });

  it('adds the songs up and says who leads', () => {
    const p = party(3, [
      [100, 900, 50],
      [2000, 1000, null],
    ]);
    expect(totalsOf(p).map((t) => [t.id, t.score])).toEqual([
      ['ada', 2100],
      ['bo', 1900],
      ['cy', 50],
    ]);
    expect(versusLead(p, 'bo', 2)).toBe('Song 3 of 3 is next: Song 3. Ada leads by 200.');
    expect(versusLead(p, 'ada', 2)).toContain('You lead by 200.');
    expect(tookSong(p, 0, 'ada')).toBe('Bo took it');
    expect(tookSong(p, 1, 'ada')).toBe('You took it');
    expect(tookSong(p, 2, 'ada')).toBeNull();
    expect(tookSong(party(1, [[null, null]]), 0, 'ada')).toBe('Nobody finished it');
  });

  it('says who took the set once it is over, and does not name a leader of a draw', () => {
    expect(versusLead(party(1, [[10, 30, 20]]), 'ada', 0)).toBe('Bo took the set by 10. Ready up to play it again.');
    expect(versusLead(party(1, [[30, 30, 20]]), 'ada', 0)).toContain('level on points');
    expect(versusLead(party(2, [[30, 30, 20]]), 'ada', 1)).toContain('It is level on points.');
  });

  it('puts the next song first and the played ones last once there are two rows', () => {
    expect(panelOrder(8, 2, (i) => i < 2)).toEqual({ order: [0, 1, 2, 3, 4, 5, 6, 7], grid: false });
    expect(panelOrder(10, 2, (i) => i < 2)).toEqual({ order: [2, 3, 4, 5, 6, 7, 8, 9, 0, 1], grid: true });
  });

  it('has a row for every player of a full party in at most five lines', () => {
    for (let n = 1; n < PARTY_MAX; n++) expect(Math.ceil(n / rowGrid(n).cols)).toBeLessThanOrEqual(5);
  });
});
