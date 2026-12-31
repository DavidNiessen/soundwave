/** Build a private, standalone Studio proof. Never place the output in public/. */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { build } from 'vite';
import { rolePackage } from '../../server/src/materials.ts';
import { checkFigure, unpackFigure } from '../../../packages/core/src/players/figure.ts';
import { digest, readMaterials } from '../../../packages/core/src/players/material.ts';

const [figurePath, materialPath] = process.argv.slice(2);
if (!materialPath) throw Error('Pass one .figure and its .swmat');
const raw = new Uint8Array(readFileSync(figurePath));
const figure = await unpackFigure(raw.buffer);
checkFigure(figure);
const { body } = rolePackage(new Uint8Array(readFileSync(materialPath)), figure.part);
await readMaterials(new Uint8Array(body).buffer, figure, await digest(raw));
const entry = new URL('./material-review.ts', import.meta.url);
const { fileURLToPath } = await import('node:url');
const result = await build({
  configFile: false,
  publicDir: false,
  build: { write: false, lib: { entry: fileURLToPath(entry), formats: ['iife'], name: 'review' } },
});
const dir = new URL('../../../test-results/', import.meta.url);
mkdirSync(dir, { recursive: true });
const output = new URL(figure.part + '-materials.html', dir);
writeFileSync(
  output,
  `<!doctype html><meta charset="utf-8"><title>Studio material comparison</title>
<style>body{background:#211e2c;color:white;font:16px system-ui;margin:2em}section{display:flex}figure{margin:0;width:33.33%;text-align:center}canvas{width:100%}input{vertical-align:middle}</style>
<h2>Studio � ${figure.part}</h2><label>Beat <input type="range" min="0" max="${figure.beats}" value="1" step=".125"> <output>1</output></label>
<section></section><p id="status">Preparing materials�</p>
<script>${result[0].output[0].code.replaceAll('</script', '<\\/script')}</script>
<script>review.run('${figure.part}','${Buffer.from(raw).toString('base64')}','${body.toString('base64')}').catch(e=>document.getElementById('status').textContent=e.message)</script>`,
);
console.log(fileURLToPath(output));
