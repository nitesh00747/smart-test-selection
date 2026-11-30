/**
 * npm run build: the package as installed by others. dist/ is committed, so installing from GitHub
 * (npm i -D github:nitesh00747/smart-test-selection) needs no build step. CI checks it is up to date.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });
await build({
  entryPoints: { cli: 'src/cli.ts', index: 'src/index.ts', playwright: 'src/playwright.ts', node: 'src/node.ts' },
  outdir: 'dist',
  bundle: true,
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['@playwright/test'],
  logLevel: 'warning',
});
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.build.json'], { stdio: 'inherit' });
// declarations keep the source's "./x.ts" imports; installed projects resolve "./x.js" to x.d.ts
for (const f of readdirSync('dist/types')) {
  const p = `dist/types/${f}`;
  writeFileSync(p, readFileSync(p, 'utf8').replace(/(from\s+['"]\.{1,2}\/[^'"]+)\.ts(['"])/g, '$1.js$2'));
}
console.log('built dist/');
