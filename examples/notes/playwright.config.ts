import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  use: { baseURL: 'http://127.0.0.1:3300' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node scripts/build-web.mjs && node --import smart-test-selection/node server/index.js',
    env: { TIA_CONTROL_PORT: '9339' },
    url: 'http://127.0.0.1:3300/',
    reuseExistingServer: !process.env.CI && process.env.TIA_RECORD !== '1',
  },
});
