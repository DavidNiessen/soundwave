/// <reference lib="webworker" />
import type { FromStage, ToStage } from './protocol';
import { proxyWorkerFetch } from '../../app/workerFetch';
import { supplyFigures } from '../players/figure';
import { createStageHost } from './stageHost';

/** The 3D stage's own thread: it draws on canvases the page hands over (see StageView). */
const scope = self as unknown as DedicatedWorkerGlobalScope;
// Where a worker cannot fetch the game's files itself (the macOS app), the page fetches them.
const fetched = proxyWorkerFetch((m, transfer) => scope.postMessage(m, transfer));
const host = createStageHost(
  (m: FromStage) => scope.postMessage(m),
  (m: FromStage, list: Transferable[]) => scope.postMessage(m, list),
);
/** The figures asked of the page that it has not answered yet. */
const wanted = new Map<string, ((file: ArrayBuffer | null) => void)[]>();
supplyFigures(
  (id, part) =>
    new Promise((done) => {
      const key = `${id}-${part}`;
      const waiting = wanted.get(key);
      if (waiting) return void waiting.push(done);
      wanted.set(key, [done]);
      scope.postMessage({ type: 'figure-wanted', id, part } satisfies FromStage);
    }),
);
self.onmessage = (e: MessageEvent<ToStage>) => {
  const m = e.data;
  if (fetched(m)) return;
  if (m.type !== 'figure') return host.handle(m);
  const key = `${m.id}-${m.part}`;
  const waiting = wanted.get(key) ?? [];
  wanted.delete(key);
  for (const done of waiting) done(m.file);
};
