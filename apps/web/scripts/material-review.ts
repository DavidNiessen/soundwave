import { Studio, frameFor } from '../src/render/players/studio';
import { supplyFigures } from '../src/render/players/figure';
import { supplyMaterials, setDetail } from '../src/render/players/materials';
import type { Part } from '@soundwave/core/chart/types';

export async function run(part: Part, figure: string, materials: string) {
  const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
  supplyFigures(async () => decode(figure));
  supplyMaterials(async () => decode(materials));
  const studio = new Studio();
  const seat = await studio.seat([{ part, look: { custom: 'a'.repeat(32) } }]);
  const frame = frameFor(seat.figures[0]);
  const input = document.querySelector('input')!;
  const views = ['Classic', 'Realistic', 'Realistic + Soundwave'].map((label) => {
    const box = document.createElement('figure');
    const canvas = document.createElement('canvas');
    box.append(canvas, label);
    document.querySelector('section')!.append(box);
    return canvas;
  });
  const draw = (i: number) => {
    seat.draw(frame, input.valueAsNumber, 1200);
    const canvas = views[i];
    canvas.width = studio.canvas.width;
    canvas.height = studio.canvas.height;
    canvas.getContext('2d')!.drawImage(studio.canvas, 0, 0);
  };
  async function render() {
    input.disabled = true;
    document.querySelector('output')!.value = input.value;
    setDetail({ quality: 'classic', shading: false });
    draw(0);
    setDetail({ quality: 'high', shading: false });
    if (!(await seat.materialsReady())) throw Error('Materials unavailable.');
    draw(1);
    setDetail({ quality: 'high', shading: true });
    draw(2);
    input.disabled = false;
    document.getElementById('status')!.textContent = '';
  }
  input.onchange = () => void render();
  await render();
}
