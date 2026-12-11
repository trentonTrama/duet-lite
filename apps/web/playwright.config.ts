import { defineConfig, devices } from '@playwright/test';

// Runs against the mock API, so it needs the Postman CLI (docs/postman.md).
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env['CI'],
  reporter: process.env['CI'] ? 'github' : 'list',
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node scripts/dev-mock.ts',
    url: 'http://127.0.0.1:5173/api/health',
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
  },
});
