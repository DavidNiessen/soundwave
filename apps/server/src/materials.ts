import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { materialHeader } from '@soundwave/core/players/material';
import { Refusal } from './accounts.ts';

export function rolePackage(bytes: Uint8Array<ArrayBuffer>, part: string) {
  const { header: h, chunk } = materialHeader(bytes);
  const role = h.roles.find((r) => r.part === part);
  if (!role) throw new Refusal(404, 'No materials for this part.');
  const maps = h.maps.map(chunk);
  const offset = maps.reduce((n, m) => n + m.length, 0);
  const head = Buffer.from(JSON.stringify({ ...h, roles: [{ ...role, offset }] }));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(head.length);
  const body = Buffer.concat([length, head, ...maps, chunk(role)]);
  return { body, hash: createHash('sha256').update(body).digest('hex') };
}

let running = 0;
export async function canonicalMaterials(data: Buffer, files: Map<string, Buffer>): Promise<Buffer> {
  if (running >= 2) throw new Refusal(429, 'Try the material upload again in a moment.');
  running++;
  try {
    const worker = new Worker(new URL('./materials.worker.ts', import.meta.url), {
      workerData: { data, figures: Object.fromEntries([...files].filter(([name]) => name !== 'materials' && name !== 'picture')) },
      resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16 },
    });
    try {
      return await new Promise<Buffer>((resolve, reject) => {
        const timer = setTimeout(() => void worker.terminate(), 15000);
        worker.once('message', (result: Uint8Array) => resolve(Buffer.from(result)));
        worker.once('error', reject);
        worker.once('exit', () => {
          clearTimeout(timer);
          reject(new Error('Material validation stopped.'));
        });
      });
    } catch {
      throw new Refusal(400, 'Invalid materials. Check the maps and final figure files.');
    } finally {
      await worker.terminate();
    }
  } finally {
    running--;
  }
}
