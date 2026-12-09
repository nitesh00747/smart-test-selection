/**
 * smart-test-selection: run only the Playwright tests a code change can affect.
 *
 *   CLI:        npx tia init | record | select | run | doctor | explain | stats | audit
 *   Playwright: import { test, expect } from 'smart-test-selection/playwright'
 *   Node apps:  node --import smart-test-selection/node server.js
 *
 * This module is the programmatic API, for custom pipelines and experiments.
 */
export { DEFAULT_CONFIG, fileForUrl, loadConfig, type Collector, type Config, type ServeMapping } from './config.js';
export { changesSince, dirtyFiles, parseDiff, type FileChange } from './diff.js';
export { assertCleanTree, buildMap, MAP_FILE, readMap, type CoverageMap, type TestRecord } from './map.js';
export { BUILTIN_RUN_ALL, playwrightArgs, selectTests, selectedKeys, type Selection } from './select.js';
export { failingTests, flakyTests } from './report.js';
export { npx } from './proc.js';
