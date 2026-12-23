import { describe, expect, it } from 'vitest';
import { readSongFile } from '../src/audio/importSong';

const utf8 = new TextEncoder();
const u32le = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255];

/** A FLAC file with these Vorbis comments and no audio: all the tag reader needs. */
function taggedFlac(name: string, comments: string[]): File {
  const vendor = utf8.encode('test');
  const tags = [...u32le(vendor.length), ...vendor, ...u32le(comments.length)];
  for (const c of comments) {
    const bytes = utf8.encode(c);
    tags.push(...u32le(bytes.length), ...bytes);
  }
  // 4096-sample blocks, 44.1 kHz, stereo, 16 bits; the rest of the stream info may be unknown (0).
  const info = new Array<number>(34).fill(0);
  info.splice(0, 4, 0x10, 0, 0x10, 0);
  info.splice(10, 4, 0x0a, 0xc4, 0x42, 0xf0);
  const size = [(tags.length >> 16) & 255, (tags.length >> 8) & 255, tags.length & 255];
  const bytes = [...utf8.encode('fLaC'), 0, 0, 0, 34, ...info, 0x84, ...size, ...tags];
  return new File([new Uint8Array(bytes)], name, { type: 'audio/flac' });
}

describe('importing a song', () => {
  it('reads the title, artist and album from the tags', async () => {
    const file = taggedFlac('01.flac', ['TITLE=Night Drive', 'ARTIST=The Testers', 'ALBUMARTIST=Various Artists', 'ALBUM=Synthesized']);
    const { meta } = await readSongFile(file);
    expect(meta).toMatchObject({
      title: 'Night Drive',
      artist: 'The Testers',
      album: 'Synthesized',
    });
  });

  it("falls back to the album's artist where the track names none", async () => {
    const { meta } = await readSongFile(taggedFlac('01.flac', ['TITLE=Night Drive', 'ALBUMARTIST=The Testers']));
    expect(meta).toMatchObject({ title: 'Night Drive', artist: 'The Testers' });
  });

  it('takes artist and title from the file name of an untagged song', async () => {
    const { meta } = await readSongFile(taggedFlac('The Testers - Night Drive.flac', []));
    expect(meta).toMatchObject({ title: 'Night Drive', artist: 'The Testers' });
  });
});
