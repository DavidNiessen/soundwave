import { parentPort, workerData } from 'node:worker_threads';
import { deflateSync, inflateSync } from 'node:zlib';
import { checkFigure, unpackFigure } from '@soundwave/core/players/figure';
import { crc32, digest, materialHeader, pngData, requireMaterial, splitCorners } from '@soundwave/core/players/material';

function canonicalPNG(bytes: Uint8Array<ArrayBuffer>, size: number) {
  const packed = pngData(bytes, size);
  const stride = size * 4 + 1;
  const { buffer: rows, engine } = inflateSync(packed, { maxOutputLength: stride * size, info: true }) as unknown as {
    buffer: Buffer;
    engine: { bytesWritten: number };
  };
  requireMaterial(engine.bytesWritten === packed.length && rows.length === stride * size);
  for (let i = 0; i < rows.length; i += stride) requireMaterial(rows[i] === 0);
  const body = deflateSync(rows, { level: 9 });
  const png = Buffer.concat([bytes.subarray(0, 41), body, bytes.subarray(-16)]);
  png.writeUInt32BE(body.length, 33);
  png.writeUInt32BE(crc32(png.subarray(37, 41 + body.length)), 41 + body.length);
  return png;
}

const { data, figures } = workerData as { data: Uint8Array<ArrayBuffer>; figures: Record<string, Uint8Array<ArrayBuffer>> };
const { header: h, chunk } = materialHeader(data);
const chunks: Uint8Array[] = [];
let offset = 0;
for (const c of [...h.maps, ...h.roles]) {
  let bytes = chunk(c);
  requireMaterial((await digest(bytes)) === c.hash);
  if ('part' in c) {
    const role = c as (typeof h.roles)[number];
    const file = figures[role.part];
    requireMaterial(file && (await digest(file)) === role.figure);
    const figure = await unpackFigure(file.slice().buffer);
    checkFigure(figure);
    requireMaterial(figure.part === role.part && figure.tris === role.tris && figure.palette.length === role.types.length);
    splitCorners(figure, bytes);
  } else {
    bytes = canonicalPNG(bytes, h.size);
  }
  chunks.push(bytes);
  c.offset = offset;
  c.length = bytes.length;
  c.hash = await digest(bytes);
  offset += bytes.length;
}
const head = Buffer.from(JSON.stringify(h));
const length = Buffer.alloc(4);
length.writeUInt32LE(head.length);
const result = Buffer.concat([length, head, ...chunks]);
materialHeader(result);
parentPort!.postMessage(result);
