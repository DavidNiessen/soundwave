import { defineConfig } from 'vitest/config';

/** `pnpm test`: the tests of every app and package. The offline tools (tools/charts) have a run of their own. */
export default defineConfig({
  test: { projects: ['apps/web', 'apps/server', 'packages/{analysis,client,core}'] },
});
