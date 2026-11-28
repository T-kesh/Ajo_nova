import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 20000,
  use: { baseURL: process.env.AJONOVA_BROWSER_URL || 'http://localhost:3200', channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true, trace: 'retain-on-failure' },
  webServer: process.env.AJONOVA_BROWSER_URL ? undefined : { command: 'npm run start -- --port 3200', url: 'http://localhost:3200', reuseExistingServer: true, timeout: 60000 },
  reporter: 'list',
});
