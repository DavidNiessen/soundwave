import { describe, expect, it } from 'vitest';
import { PARTS } from '@soundwave/core/chart/types';
import { cleanLook, settle } from '../src/storage/worn';
import { SPOTS, THINGS, thingWith } from '../src/ui/youThings';

describe('the You tab', () => {
  it('has every place for a sticker on one thing the player can open, at every part', () => {
    for (const part of PARTS) {
      const on = THINGS[part].flatMap((t) => t.spots);
      expect([...on].sort()).toEqual(SPOTS[part].map((_, i) => i));
      SPOTS[part].forEach((_, i) => expect(thingWith(part, i).spots).toContain(i));
    }
  });

  it('sends what was changed while signed out, and else takes the server’s word', () => {
    const [mine, theirs] = [{ top: '#ffd23d' }, { top: '#3ddc84' }];
    expect(settle(undefined, mine, true)).toBe('keep');
    expect(settle(theirs, mine, true)).toBe('send');
    expect(settle(theirs, mine, false)).toBe('take');
    // Going back to nothing of one's own is a change as well.
    expect(settle(theirs, null, true)).toBe('send');
    // A new account starts with what is worn here, if anything is.
    expect(settle(null, mine, false)).toBe('send');
    expect(settle(null, null, false)).toBe('keep');
    expect(settle(null, {}, false)).toBe('keep');
  });

  it('reads a kept look, whatever is stored', () => {
    expect(cleanLook({ character: 'x', top: '#fff', bottom: 3, other: 'y' })).toEqual({ character: 'x', top: '#fff' });
    expect(cleanLook({})).toBeNull();
    expect(cleanLook('nonsense')).toBeNull();
  });
});
