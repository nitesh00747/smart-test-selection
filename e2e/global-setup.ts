import { rmSync } from 'node:fs';
import { buildBundle } from '../scripts/bundle.ts';
import { FRAGMENTS_DIR } from '../src/map.ts';

export default async function globalSetup() {
  // BUNDLE=1 serves the browser code as one esbuild bundle with a source map (like a Vite/webpack app)
  if (process.env.BUNDLE === '1') await buildBundle();
  // A recording starts clean, so a map never mixes two runs (npm run record checks the tree is clean first)
  if (process.env.TIA_RECORD === '1') rmSync(FRAGMENTS_DIR, { recursive: true, force: true });
}
