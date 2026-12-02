import { defineConfig, devices } from '@playwright/test'

/** End-to-end check of the main journey on a phone-sized screen, using the built app and sample data. */
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4175',
    trace: 'off',
    ...devices['iPhone 13'],
    browserName: 'chromium',
    defaultBrowserType: 'chromium',
  },
  webServer: {
    command: 'npx vite preview --port 4175 --strictPort --bypass-lock',
    url: 'http://localhost:4175',
    reuseExistingServer: !process.env.CI,
  },
})
