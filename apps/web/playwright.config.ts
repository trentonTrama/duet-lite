import { defineConfig, devices } from '@playwright/test';

// Runs against the mock API, so it needs the Postman CLI (docs/postman.md). It always starts its own
// server: one already on 5173 may be pointed at the backend instead of the mock.
export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/warm-mock.ts',
  forbidOnly: !!process.env['CI'],
  // On CI the `github` reporter alone prints nothing until the end, so a hang leaves no clue.
  reporter: process.env['CI'] ? [['github'], ['list']] : 'list',
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node scripts/dev-mock.ts',
    url: 'http://127.0.0.1:5173/api/health',
    reuseExistingServer: false,
    // Lets the script stop the mock and Vite it started; a kill would leave them on their ports.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 120_000,
  },
});
