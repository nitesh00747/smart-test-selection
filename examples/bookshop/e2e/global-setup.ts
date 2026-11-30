import { buildBundle } from '../scripts/bundle.ts';

/** BUNDLE=1 serves the browser code as one esbuild bundle with a source map (like a Vite/webpack app). */
export default async function globalSetup() {
  if (process.env.BUNDLE === '1') await buildBundle();
}
