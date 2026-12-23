import { beforeEach, describe, expect, it, vi } from 'vitest';

const songCover = vi.fn<(id: string, hash?: string) => Promise<Blob>>();
vi.mock('@soundwave/client/client', () => ({ online: { songCover, snapshot: () => ({ server: 'https://a.example' }) } }));
const { serverCover } = await import('../src/net/serverCovers');

describe('covers of server songs', () => {
  beforeEach(() => void songCover.mockReset());

  it('fetches a cover once, and again when it changes', async () => {
    songCover.mockImplementation(async () => new Blob(['x']));
    await Promise.all([serverCover({ id: 'a', cover: true, coverHash: '1' }), serverCover({ id: 'a', cover: true, coverHash: '1' })]);
    expect(songCover).toHaveBeenCalledTimes(1);
    await serverCover({ id: 'a', cover: true, coverHash: '2' });
    expect(songCover).toHaveBeenLastCalledWith('a', '2');
  });

  it('asks again after a failure', async () => {
    songCover.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Blob(['x']));
    const song = { id: 'b', cover: true, coverHash: '1' };
    expect(await serverCover(song)).toBeNull();
    expect(await serverCover(song)).toBeInstanceOf(Blob);
  });

  it('asks for nothing where the song has no cover', async () => {
    expect(await serverCover({ id: 'c', cover: false })).toBeNull();
    expect(songCover).not.toHaveBeenCalled();
  });
});
