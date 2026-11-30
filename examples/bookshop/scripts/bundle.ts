/** Bundle the browser code like a production front end would: one file plus a source map. */
import { build } from 'esbuild';

export async function buildBundle() {
  await build({
    entryPoints: ['app/public/js/main.js'],
    outfile: 'app/public/dist/main.js',
    bundle: true,
    format: 'esm',
    minify: true,
    sourcemap: true,
    // The map is served as /js/main.js.map but lives in app/public/dist/: sources resolve from here
    sourceRoot: 'app/public/dist/',
    logLevel: 'warning',
  });
}

if (import.meta.url === `file://${process.argv[1]}`) await buildBundle();
