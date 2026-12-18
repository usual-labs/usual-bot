/**
 * Playwright against demo mode: made-up gateways and Bots, never a real gateway. It starts the dev
 * server on its own ports (8713 for our server, 5113 for the page) unless one already runs there;
 * set USUALBOT_API_PORT and USUALBOT_PAGE_PORT to use others. Run it under `taskpolicy -c utility`.
 */
import { defineConfig, devices } from '@playwright/test'

const apiPort = Number(process.env.USUALBOT_API_PORT ?? 8713)
const pagePort = Number(process.env.USUALBOT_PAGE_PORT ?? 5113)

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${pagePort}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm dev',
    env: { USUALBOT_DEMO: '1', USUALBOT_API_PORT: String(apiPort), USUALBOT_PAGE_PORT: String(pagePort) },
    url: `http://localhost:${pagePort}`,
    reuseExistingServer: true,
    timeout: 120_000
  }
})
