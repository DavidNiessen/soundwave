import { PORTRAITS, Studio, portraitFrame } from '../render/players/studio';

/**
 * Dev-only: takes the menus' pictures of the band (packages/brand/band) from the figures the stage has.
 * Open /#pictures; `__shoot(name, frame, frames, width)` in the console gives one frame of a
 * picture's loop as a PNG data URL (frame 0 is the still). tools/stage/players/pictures.py asks for
 * them all and packs them.
 */
export async function runBandPictures(root: HTMLElement) {
  const studio = new Studio();
  root.replaceChildren(studio.canvas);
  type Name = keyof typeof PORTRAITS;
  const seated = new Map<Name, Awaited<ReturnType<Studio['seat']>>>();
  Object.assign(window, {
    async __shoot(name: Name, frame: number, frames: number, width: number) {
      const sitting = seated.get(name) ?? (await studio.seat(PORTRAITS[name].sitters));
      seated.set(name, sitting);
      sitting.draw(portraitFrame(name, sitting.figures), (frame / frames) * PORTRAITS[name].beats, width);
      return studio.canvas.toDataURL('image/png');
    },
  });
  await Promise.resolve();
  document.title = 'pictures ready';
}
