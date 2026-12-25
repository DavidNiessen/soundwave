import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { PARTS, type Part } from '@soundwave/core/chart/types';
import type { ContentId, ContentItem } from '@soundwave/core/net/protocol';
import { serverContent } from '../net/serverContent';

export const useServerContent = () => useSyncExternalStore(serverContent.subscribe, serverContent.snapshot);

/** The characters the server the player is on adds to the game, where they want them. */
export function useServerCharacters(): ContentItem[] {
  const { on, items } = useServerContent();
  return useMemo(() => (on ? (items ?? []).filter((i) => i.kind === 'character') : []), [on, items]);
}

/** The parts a server's character can play: on the others the band's own stands in. */
export const partsOfCharacter = (c: ContentItem): Part[] => PARTS.filter((p) => c.files[p]);

/** The picture of a thing from the server: null until it is here, or where there is none. */
export function useContentPicture(id: ContentId | undefined): string | null {
  const [got, setGot] = useState<{ id: ContentId; url: string | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    void serverContent.picture(id).then((url) => live && setGot({ id, url }));
    return () => {
      live = false;
    };
  }, [id]);
  return got && got.id === id ? got.url : null;
}
