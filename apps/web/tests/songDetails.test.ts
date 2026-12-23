import { describe, expect, it } from 'vitest';
import type { SharedSong } from '@soundwave/core/net/protocol';
import { coverHashOf, detailsDiff } from '../src/net/songDetails';
import type { SongMeta } from '../src/storage/db';
import { albumName } from '../src/ui/albumName';

const there: SharedSong = {
  id: 'a',
  uid: 'u',
  hash: 'h',
  title: 'Song',
  artist: 'Band',
  album: '',
  duration: 30,
  size: 1,
  audio: true,
  qualities: [],
  cover: false,
  coverHash: '',
  by: null,
  created: 1,
};
const mine: SongMeta = { id: 'a', title: 'Song', artist: 'Band', fileName: 'a.mp3', mime: '', size: 1, duration: 30, addedAt: 1 };

describe('details that differ from the server', () => {
  it('are none for the same song', () => {
    expect(detailsDiff(mine, there, '')).toBeNull();
    expect(detailsDiff({ ...mine, title: ' Song ', artist: '' }, { ...there, artist: 'Unknown artist' }, '')).toBeNull();
  });

  it('name each field with what it says there and here', () => {
    const cover = new Blob(['x'], { type: 'image/png' });
    expect(detailsDiff({ ...mine, title: 'New', album: 'LP', cover }, there, 'other')).toEqual({
      title: { from: 'Song', to: 'New' },
      album: { from: '', to: 'LP' },
      cover: { to: cover },
    });
    expect(detailsDiff(mine, { ...there, cover: true, coverHash: 'x' }, '')).toEqual({ cover: { to: null } });
  });

  it('leave out what the server does not say, and what it would cut or not take', () => {
    const { album: _a, coverHash: _c, ...older } = there;
    expect(detailsDiff({ ...mine, album: 'LP' }, older, 'x')).toBeNull();
    const long = 'x'.repeat(250);
    expect(detailsDiff({ ...mine, title: long }, { ...there, title: long.slice(0, 200) }, '')).toBeNull();
    expect(detailsDiff(mine, { ...there, coverHash: 'x' }, undefined)).toBeNull();
  });

  it('hash a cover as the server does', async () => {
    expect(await coverHashOf(undefined)).toBe('');
    expect(await coverHashOf(new Blob(['abc'], { type: 'image/png' }))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(await coverHashOf(new Blob(['abc'], { type: 'image/bmp' }))).toBeUndefined();
  });
});

it('shows a song without an album as a single', () => {
  expect(albumName({ title: 'Song' })).toBe('Song - Single');
  expect(albumName({ title: 'Song', album: 'LP' })).toBe('LP');
});
