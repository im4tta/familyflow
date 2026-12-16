import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Vercel runs api/ as native Node ES modules without bundling, so every relative import reachable from it
 * (api/ and shared/) must name its file with a `.js` extension. Vitest resolves extensionless imports itself,
 * so without this check a missing extension only shows up as the deployed API crashing on every request.
 */
const filesIn = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return filesIn(p);
    return e.name.endsWith('.ts') ? [p] : [];
  });

describe('server-side imports', () => {
  it('use .js extensions on relative paths', () => {
    const bad = ['api', 'shared'].flatMap(filesIn).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*'(\.{1,2}\/[^']+)'/g)]
        .map((m) => m[1])
        .filter((spec) => !spec.endsWith('.js'))
        .map((spec) => `${file}: ${spec}`),
    );
    expect(bad).toEqual([]);
  });
});
