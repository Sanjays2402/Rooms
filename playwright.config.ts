import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 6,
  timeout: 40_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: 'http://localhost:4183',
    viewport: { width: 1280, height: 800 },
    colorScheme: 'dark',
    channel: process.env.E2E_CHANNEL || undefined,
  },
  webServer: {
    command: 'npx vite preview',
    url: 'http://localhost:4183',
    reuseExistingServer: !process.env.CI,
  },
})
