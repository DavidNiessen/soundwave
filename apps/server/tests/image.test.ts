/**
 * The server's Docker image carries only the workspace packages the server runs with. One that is
 * not copied in works in development and fails in the image, so the image is checked here.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { JOIN_FILES } from '../src/joinPage.ts';

const root = resolve(import.meta.dirname, '../../..');
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const dockerfile = read('apps/server/Dockerfile');
const allowed = read('.dockerignore').split(/\r?\n/);

interface Manifest {
  dependencies?: Record<string, string>;
}
const dependencies = (dir: string) => Object.keys((JSON.parse(read(`${dir}/package.json`)) as Manifest).dependencies ?? {});
const local = (names: string[]) => names.filter((n) => n.startsWith('@soundwave/')).map((n) => n.slice('@soundwave/'.length));

/** The workspace packages the server runs with, and those they run with. */
function runsWith(): string[] {
  const found = new Set<string>();
  const queue = local(dependencies('apps/server'));
  while (queue.length) {
    const name = queue.pop()!;
    if (found.has(name)) continue;
    found.add(name);
    queue.push(...local(dependencies(`packages/${name}`)));
  }
  return [...found].sort();
}

describe('the server’s image', () => {
  it('installs and carries every package the server runs with', () => {
    expect(runsWith()).toContain('core');
    for (const name of runsWith()) {
      expect(dockerfile, `apps/server/Dockerfile installs ${name}`).toContain(`COPY packages/${name}/package.json packages/${name}/`);
      expect(allowed, `.dockerignore lets ${name} in`).toContain(`!packages/${name}/package.json`);
    }
    expect(dockerfile).toContain('COPY packages/core/src packages/core/src');
    expect(allowed).toContain('!packages/core/src');
  });

  it('imports nothing it does not depend on', () => {
    // A package only a test needs (a dev dependency) is not in the image.
    const known = dependencies('apps/server');
    for (const file of readdirSync(join(root, 'apps/server/src')).filter((f) => f.endsWith('.ts'))) {
      for (const [, name] of read(`apps/server/src/${file}`).matchAll(/from '((?:@[^/']+\/)?[^./'@:][^/':]*)(?:\/[^']*)?'/g))
        expect(known, `${file} imports ${name}`).toContain(name);
    }
  });

  it('copies in the pictures and typeface of the page an invite opens', () => {
    for (const f of JOIN_FILES) {
      expect(existsSync(join(root, 'packages/brand', f)), `${f} exists`).toBe(true);
      const copied = dockerfile.includes(`packages/brand/${f}`) || dockerfile.includes(`COPY packages/brand/${f.split('/')[0]} `);
      expect(copied, `apps/server/Dockerfile copies ${f}`).toBe(true);
      expect(allowed, `.dockerignore lets ${f} in`).toContain(`!packages/brand/${f.split('/')[0]}`);
    }
  });

  it('installs from the workspace’s lockfile, as it is', () => {
    expect(dockerfile).toMatch(/pnpm install --frozen-lockfile/);
    expect(allowed).toContain('!pnpm-lock.yaml');
  });
});
