import { defineConfig, devices } from '@playwright/test'

const port = 3101
const origin = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './tests/production',
  outputDir: './test-results/production',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: './playwright-report/production' }], ['list']]
    : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: origin,
    // Keep requests observable and avoid serving a cached shell without response headers.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm exec -- vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: origin,
  },
})
