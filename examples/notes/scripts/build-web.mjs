// The front end is built like a Vite/webpack app: one minified bundle plus a source map, in web/dist/.
import { build } from 'esbuild';

await build({ entryPoints: ['web/src/app.js'], outfile: 'web/dist/app.js', bundle: true, minify: true, format: 'esm', sourcemap: true, logLevel: 'warning' });
