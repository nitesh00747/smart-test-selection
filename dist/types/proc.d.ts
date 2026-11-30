/**
 * Run a command the same way on Linux, macOS and Windows.
 * On Windows `npx` is `npx.cmd`, and Node only starts .cmd files through a shell.
 */
import { type SpawnSyncOptionsWithStringEncoding, type SpawnSyncReturns } from 'node:child_process';
type SpawnSyncOptions = Omit<SpawnSyncOptionsWithStringEncoding, 'encoding'>;
export declare function npx(args: string[], options?: SpawnSyncOptions): SpawnSyncReturns<string>;
export {};
