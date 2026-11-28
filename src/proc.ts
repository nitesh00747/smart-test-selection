/**
 * Run a command the same way on Linux, macOS and Windows.
 * On Windows `npx` is `npx.cmd`, and Node only starts .cmd files through a shell.
 */
import { spawnSync, type SpawnSyncOptionsWithStringEncoding, type SpawnSyncReturns } from 'node:child_process';

type SpawnSyncOptions = Omit<SpawnSyncOptionsWithStringEncoding, 'encoding'>;

const WINDOWS = process.platform === 'win32';
const quote = (a: string) => (/^[\w./:=@,+-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);

export function npx(args: string[], options: SpawnSyncOptions = {}): SpawnSyncReturns<string> {
  const opts = { ...options, encoding: 'utf8' as const };
  return WINDOWS
    ? spawnSync(['npx', ...args].map(quote).join(' '), { ...opts, shell: true })
    : spawnSync('npx', args, opts);
}
