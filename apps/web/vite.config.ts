import { createReadStream, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { defaultClientConditions, defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * Lets the page use threads (SharedArrayBuffer), which the stem model needs to run at a bearable
 * speed on a processor. A host serving the built game has to send the same two headers.
 */
const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

/**
 * The dev server hands out the repository's own stem models at /models/htdemucs/, to try one before
 * it is pushed (`soundwave.dev.stem-model`, see src/analysis/separation/model.ts). A build leaves
 * them out: the game downloads its model from the repository.
 */
const localStemModels: Plugin = {
  name: 'soundwave:local-stem-models',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/models/htdemucs', (req, res, next) => {
      const file = join(import.meta.dirname, '../../models/htdemucs', basename(new URL(req.url ?? '/', 'http://localhost').pathname));
      const found = statSync(file, { throwIfNoEntry: false });
      if (!found?.isFile()) return next();
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', found.size);
      createReadStream(file).pipe(res);
    });
  },
};

export default defineConfig({
  // The website is served from a sub-path on GitHub Pages (/soundwave/); the release workflow sets it.
  base: process.env.BASE_PATH ?? '/',
  define: { __APP_VERSION__: JSON.stringify(process.env.APP_VERSION ?? version) },
  plugins: [react(), localStemModels],
  clearScreen: false,
  preview: { headers: isolation },
  server: {
    port: 5173,
    strictPort: true,
    headers: isolation,
    // The built stage files are not watched: a change under public/ reloads the whole page, and
    // rebuilding the stage rewrites them one after another (refresh by hand to see a new build).
    watch: { ignored: ['**/public/stage/**'] },
  },
  // Only index.html is an entry: the page waits while its dependencies are scanned for.
  // Bundled up front so the dev server does not reload the page mid-analysis on finding it.
  // ONNX Runtime in the build that loads its script and WebAssembly file from public/ort (see
  // scripts/copy-models.mjs) instead of carrying them inside the bundle.
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
  optimizeDeps: { entries: ['index.html'], include: ['fft.js'], exclude: ['onnxruntime-web'] },
  worker: { format: 'es' },
  build: { target: 'es2023', chunkSizeWarningLimit: 4000 },
});
