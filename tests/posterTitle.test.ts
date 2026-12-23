import { describe, expect, it } from 'vitest';
import { posterTitle } from '../src/ui/posterTitle';

describe('a song’s name on a poster', () => {
  it('leaves out what a video site adds and an artist said twice', () => {
    expect(posterTitle('The Lanterns - Paper Suns (Official Video)', 'The Lanterns')).toBe('Paper Suns');
    expect(posterTitle('Paper Suns [Official Music Video] (HD)')).toBe('Paper Suns');
    expect(posterTitle('Björn – Night Grid (Lyrics)', 'björn')).toBe('Night Grid');
  });
  it('keeps what belongs to the song', () => {
    expect(posterTitle('Paper Suns (Extended Mix)')).toBe('Paper Suns (Extended Mix)');
    expect(posterTitle('Night - Day', 'Kassette')).toBe('Night - Day');
    expect(posterTitle('Audio', 'Kassette')).toBe('Audio');
    expect(posterTitle('Unofficial (Officially Yours)')).toBe('Unofficial (Officially Yours)');
  });
  it('never ends up with nothing', () => {
    expect(posterTitle('(Official Video)')).toBe('(Official Video)');
    expect(posterTitle('')).toBe('');
  });
});
