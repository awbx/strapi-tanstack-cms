import { defineConfig, devices } from '@playwright/test'

import { CLIENT_URL } from './tests/helpers/env'

/*
 * Every spec starts as a visitor who already answered the cookie banner
 * ("necessary + preferences", policy version 1), so the bar never covers
 * what a test clicks. consent.spec.ts starts with no answer.
 */
const consentAnswered = {
  cookies: [
    {
      name: 'cms_consent',
      value: `1.1.${Math.floor(Date.now() / 1000)}.p.e2e-visitor-0001`,
      domain: new URL(CLIENT_URL).hostname,
      path: '/',
      expires: Math.floor(Date.now() / 1000) + 86_400,
      httpOnly: false,
      secure: false,
      sameSite: 'Lax' as const,
    },
  ],
  origins: [],
}

/*
 * Runs against a stack that is already up: `pnpm e2e` (repository root)
 * builds and starts docker-compose.e2e.yml, then runs this inside the
 * compose network. See README.md.
 */
export default defineConfig({
  testDir: './tests',
  // One Strapi, one Mailpit, shared rate limits: one test at a time.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: CLIENT_URL,
    storageState: consentAnswered,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  outputDir: 'test-results',
})
