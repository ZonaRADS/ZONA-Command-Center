import { defineConfig, devices } from '@playwright/test';

/**
 * Two environments:
 *  - "static": the built PWA served without a backend (`vite preview`) → demo mode and local-only mode.
 *  - "cloud":  the real Worker + local D1 via `wrangler dev` with the localhost-only dev auth bypass,
 *              used to verify end-to-end sync between two isolated browser profiles ("devices").
 * Mobile projects use Chromium device emulation; they are not a substitute for a physical iPhone.
 */
const chrome = { channel: 'chrome' as const };

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e.json' }]],
  use: { trace: 'retain-on-failure', serviceWorkers: 'block' },
  projects: [
    { name: 'static-desktop', testMatch: /(static|backup|a11y|import|live-prices)\.spec\.ts/, use: { ...chrome, baseURL: "http://localhost:4173", viewport: { width: 1440, height: 900 } } },
    { name: 'static-iphone', testMatch: /(static|a11y)\.spec\.ts/, use: { ...devices['iPhone 15 Pro'], ...chrome, baseURL: 'http://localhost:4173', defaultBrowserType: 'chromium' } },
    { name: 'cloud', testMatch: /cloud\.spec\.ts/, use: { ...chrome, baseURL: 'http://localhost:8787', viewport: { width: 1280, height: 800 } } },
    { name: 'screenshots', testMatch: /screenshots\.spec\.ts/, use: { ...chrome, baseURL: 'http://localhost:4173' } },
  ],
  webServer: [
    { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 60_000 },
    {
      command:
        'npx wrangler d1 migrations apply zona --local --persist-to .wrangler/e2e-state && npx wrangler dev --local --port 8787 --var ENVIRONMENT:development --var DEV_AUTH_BYPASS:true --var APP_ORIGIN:http://localhost:8787 --persist-to .wrangler/e2e-state',
      url: 'http://localhost:8787/api/health',
      reuseExistingServer: true,
      timeout: 120_000,
      env: { WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
    },
  ],
});
