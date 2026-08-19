import { loadEnvConfig } from '@next/env';
import { defineConfig, devices } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

loadEnvConfig(process.cwd());
loadE2EEnv();

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000';
const chromiumExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const nativeChromium = chromiumExecutable
  ? { launchOptions: { executablePath: chromiumExecutable } }
  : {};
const hasE2EAccount = Boolean(
  process.env.E2E_TEST_USER_EMAIL && process.env.E2E_TEST_USER_PASSWORD
);

function loadE2EEnv() {
  const envPath = join(process.cwd(), '.env.e2e.local');
  if (!existsSync(envPath)) return;

  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2];
    }
  }
}

export default defineConfig({
  testDir: './tests/e2e',
  // Authenticated tests share one dedicated account and change its data.
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  // Authenticated journeys include several Supabase-backed mutations.
  timeout: 60_000,
  reporter: 'html',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'public chromium',
      testMatch: /public\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], ...nativeChromium },
    },
    {
      name: 'public mobile',
      testMatch: /public\.spec\.ts/,
      use: { ...devices['Pixel 5'], ...nativeChromium },
    },
    ...(hasE2EAccount
      ? [
          {
            name: 'setup',
            testMatch: /auth\.setup\.ts/,
            use: nativeChromium,
          },
          {
            name: 'authenticated chromium',
            testIgnore: [/public\.spec\.ts/, /auth\.setup\.ts/, /mobile\.spec\.ts/],
            use: {
              ...devices['Desktop Chrome'],
              ...nativeChromium,
              storageState: 'playwright/.auth/user.json',
            },
            dependencies: ['setup'],
          },
          {
            name: 'authenticated mobile',
            testMatch: /mobile\.spec\.ts/,
            use: {
              ...devices['Pixel 5'],
              ...nativeChromium,
              // The bundled Chromium's mobile emulation reports a scaled layout
              // viewport, which makes fixed controls impossible to hit. Keep the
              // phone viewport and touch input while exercising the real CSS layout.
              isMobile: false,
              hasTouch: true,
              storageState: 'playwright/.auth/user.json',
            },
            dependencies: ['setup'],
          },
        ]
      : []),
  ],
  // A supplied preview URL is tested directly; otherwise start the local app.
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: 'npm run dev',
        url: baseURL,
        timeout: 120_000,
        reuseExistingServer: !process.env.CI,
      },
});
