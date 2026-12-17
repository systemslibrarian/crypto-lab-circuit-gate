import { defineConfig, devices } from '@playwright/test';

/**
 * E2E runs against the production build served by `vite preview`, so what
 * passes here is what ships. Two projects:
 *   - a11y   — the axe WCAG gate plus the arithmetic oracles in e2e/gate.ts.
 *   - claims — does the page tell the truth (claims, challenge, reading).
 *
 * THE PORT IS ONE CONSTANT, READ THREE TIMES. `PORT` feeds `baseURL`,
 * `webServer.command` and `webServer.url`. Playwright's `reuseExistingServer`
 * hands the suites whatever answers on the port, so a port shared with a
 * sibling lab silently tests the sibling's build; e2e/identity.ts refuses to
 * continue if that happens. 4690 was free in the catalog's
 * tools/playwright-ports.json registry when this lab was built (2026-12-17).
 */
const PORT = 4690;
const BASE = `http://localhost:${PORT}/crypto-lab-circuit-gate/`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  // One worker: the a11y gate is a measurement, and the lattice work on this
  // page is CPU-bound. A second browser on the same two cores changes both.
  workers: 1,
  timeout: 240_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'list' : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE,
    colorScheme: 'dark',
  },
  projects: [
    {
      name: 'a11y',
      testMatch: /a11y\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], colorScheme: 'dark' },
    },
    {
      name: 'claims',
      testMatch: /(?:claims|challenge|reading)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], colorScheme: 'dark' },
    },
  ],
  webServer: {
    // Build before serving: `vite preview` serves whatever is in dist/, so a
    // failed build would otherwise leave the last good bundle under test.
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: BASE,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
