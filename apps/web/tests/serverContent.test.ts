/** Characters from a server: which looks may be shown, and that everyone's follow at once. */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setDetail } from '../src/render/players/materials';
import { online } from '@soundwave/client/client';
import type { ContentList, Topic } from '@soundwave/core/net/protocol';
import { seenIn, serverContent } from '../src/net/serverContent';
import { loadFigure } from '../src/render/players/figure';
import { cleanLook } from '../src/storage/worn';

const ID = 'ab'.repeat(16);
const GONE = 'cd'.repeat(16);
const LEAD = readFileSync(new URL('../public/players/ace-lead.figure', import.meta.url));
const listed = (b: Uint8Array) => ({ hash: createHash('sha256').update(b).digest('hex'), size: b.length });
const list = (items: ContentList['items']): ContentList => ({ items, most: 50, used: 0, room: 1 });
const zed = (file = listed(LEAD)) => ({ id: ID, kind: 'character' as const, name: 'Zed', files: { lead: file }, created: 1 });

let offered: ContentList;
let served: Uint8Array;
let changed: (() => void) | undefined;
beforeEach(() => {
  offered = list([zed()]);
  served = LEAD;
  vi.spyOn(online, 'content').mockImplementation(() => Promise.resolve(offered));
  vi.spyOn(online, 'contentFile').mockImplementation(() => Promise.resolve(new Blob([new Uint8Array(served)])));
  vi.spyOn(online, 'onChanged').mockImplementation((_: readonly Topic[], fn) => {
    changed = () => fn(null);
    return () => void (changed = undefined);
  });
});
afterEach(() => {
  setDetail({ quality: 'classic', shading: false });
  serverContent.connect(null);
  serverContent.setOn(true);
  vi.restoreAllMocks();
});

it('shows a character the server has, and the band’s own once it is removed', async () => {
  serverContent.connect('https://a.example');
  await serverContent.refresh();
  const look = { custom: ID, top: '#ff0000' };
  expect(serverContent.seen(look)).toBe(look);
  expect(serverContent.seen({ custom: GONE, top: '#ff0000' })).toEqual({ top: '#ff0000' });
  offered = list([]);
  changed!();
  await vi.waitFor(() => expect(serverContent.seen(look)).toEqual({ top: '#ff0000' }));
  expect(serverContent.seen(undefined)).toBeUndefined();
  const own = { character: 'ace' as const };
  expect(serverContent.seen(own)).toBe(own);
});

it('shows none of it to a player who switched it off', async () => {
  serverContent.connect('https://a.example');
  await serverContent.refresh();
  serverContent.setOn(false);
  expect(serverContent.seen({ custom: ID })).toEqual({});
  expect(await serverContent.figure(ID, 'lead')).toBeNull();
  serverContent.setOn(true);
  expect(seenIn(serverContent.snapshot(), { custom: ID })).toEqual({ custom: ID });
});

it('gives a figure the id its server gave it, and has none for a part it does not play', async () => {
  serverContent.connect('https://a.example');
  await serverContent.refresh();
  expect(await loadFigure(ID, 'lead')).toMatchObject({ id: ID, part: 'lead' });
  await expect(loadFigure(ID, 'drums')).rejects.toThrow('is not here');
});

it('refuses a file that is not the one on the list', async () => {
  serverContent.connect('https://a.example');
  await serverContent.refresh();
  served = Uint8Array.from(LEAD);
  served[served.length - 20] ^= 1;
  expect(await serverContent.figure(ID, 'lead')).toBeNull();
});

it('keeps the choice of a server’s character on the device, and nothing that is not an id', () => {
  expect(cleanLook({ custom: ID, top: '#ff0000' })).toEqual({ custom: ID, top: '#ff0000' });
  expect(cleanLook({ custom: '../../etc', top: '#ff0000' })).toEqual({ top: '#ff0000' });
});

it('does not request materials for Classic, disabled content or unsupported servers', async () => {
  const supports = vi.spyOn(online, 'supportsMaterials').mockResolvedValue(false);
  const info = vi.spyOn(online, 'materialInfo');
  serverContent.connect('https://a.example');
  await serverContent.refresh();
  const ask = () => serverContent.material(ID, 'lead', listed(LEAD).hash);
  expect(await ask()).toBeNull();
  serverContent.setOn(false);
  setDetail({ quality: 'high', shading: true });
  expect(await ask()).toBeNull();
  expect(supports).not.toHaveBeenCalled();
  serverContent.setOn(true);
  expect(await ask()).toBeNull();
  expect(supports).toHaveBeenCalledOnce();
  expect(info).not.toHaveBeenCalled();
});
