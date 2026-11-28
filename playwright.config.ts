import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // Each worker starts its own app server (e2e/app-server.ts), so workers never share carts or
  // reviews, and recording works in parallel too. Tests inside a file run in order.
  fullyParallel: false,
  retries: 0,
  // The experiment plants bugs that make many tests fail; shorter waits keep it fast
  ...(process.env.TIA_FAIL_FAST === '1' ? { timeout: 8_000, expect: { timeout: 1_500 } } : {}),
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['junit', { outputFile: 'test-results/junit.xml' }]] : 'list',
  globalSetup: './e2e/global-setup.ts',
  use: {
    testIdAttribute: 'data-test',
    actionTimeout: process.env.TIA_FAIL_FAST === '1' ? 1_500 : 0,
    trace: 'retain-on-failure',
  },
  // Coverage comes from V8, so recording uses Chromium. The tests themselves are browser-neutral.
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
