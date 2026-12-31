import { readFileSync } from 'node:fs';
import { canonicalMaterials, rolePackage } from '../../../apps/server/src/materials.ts';
import { digest, materialHeader, readMaterials } from '../../../packages/core/src/players/material.ts';
import { checkFigure, unpackFigure } from '../../../packages/core/src/players/figure.ts';

const [bundle, ...paths] = process.argv.slice(2);
if (!bundle || !paths.length) throw Error('Usage: node check_material.mjs character.swmat part.figure ...');
const files = new Map();
for (const path of paths) {
  const file = readFileSync(path);
  const figure = await unpackFigure(new Uint8Array(file).buffer);
  checkFigure(figure);
  files.set(figure.part, file);
}
const bytes = await canonicalMaterials(readFileSync(bundle), files);
for (const role of materialHeader(bytes).header.roles) {
  const raw = new Uint8Array(files.get(role.part));
  const { body } = rolePackage(bytes, role.part);
  const { mesh, size } = await readMaterials(new Uint8Array(body).buffer, await unpackFigure(raw.buffer), await digest(raw));
  console.log(role.part, size, 'px', body.length, 'bytes', mesh.source.length, 'render vertices');
}
