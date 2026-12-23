/** What a video site adds to a song's name, in brackets: it says nothing about the song. */
const NOISE =
  /\s*[([](?:the\s+)?(?:official(?:\s+(?:hd|4k|music|lyrics?|audio|video|visuali[sz]er|clip))*|(?:music|lyrics?)\s+video|lyrics?|visuali[sz]er|audio|hd|hq|4k)[)\]]/gi;
const plain = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * A song's name as a poster says it: without "(Official Video)" and the like, and without the artist
 * in front of it where the artist is known (files are often named "Artist - Title"). The stored
 * title is not touched, and lists sorted by title keep showing it whole.
 */
export function posterTitle(title: string, artist = ''): string {
  let out = title.replace(NOISE, '').trim();
  const cut = /\s+[-–—]\s+/.exec(out);
  if (cut && plain(artist) && plain(out.slice(0, cut.index)) === plain(artist)) out = out.slice(cut.index + cut[0].length).trim();
  return out || title;
}
