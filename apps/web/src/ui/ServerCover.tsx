import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SharedSong } from '@soundwave/core/net/protocol';
import { serverCover } from '../net/serverCovers';
import { serverSongs } from '../net/serverSongs';
import { Cover } from './Cover';
import { useNear } from './MatchArt';

/** The cover of a server's song (undefined until it has come). `on` holds it off until it is near the screen. */
function useServerCover(song: SharedSong | undefined, on: boolean) {
  const [blob, setBlob] = useState<Blob | undefined>();
  const { id, cover = false, coverHash } = song ?? {};
  useEffect(() => {
    if (!id || !cover) return setBlob(undefined);
    if (!on) return;
    let live = true;
    void serverCover({ id, cover, coverHash }).then((b) => live && setBlob(b ?? undefined));
    return () => {
      live = false;
    };
  }, [id, cover, coverHash, on]);
  return blob;
}

/** The cover of a song on the server, fetched once it is near the screen. */
export function ServerCover({ song, className }: { song: SharedSong; className?: string }) {
  const [ref, near] = useNear<HTMLElement>();
  return <Cover ref={ref} blob={useServerCover(song, near)} title={song.title} className={className} />;
}

/** The cover of a song that may be the player's own (`blob`), or else the server's, where it has the song. */
export function SongCover({ id, blob, title, className }: { id: string; blob?: Blob; title: string; className?: string }) {
  const { list } = useSyncExternalStore(serverSongs.subscribe, serverSongs.snapshot);
  const [ref, near] = useNear<HTMLElement>();
  const there = useServerCover(blob ? undefined : list.find((x) => x.id === id), near);
  return <Cover ref={ref} blob={blob ?? there} title={title} className={className} />;
}
