import { defineConfig, devices } from "@playwright/test";

import { localSupabase } from "./e2e/support/local-supabase/local-supabase";

const local = localSupabase();

export default defineConfig({
  globalSetup: "./e2e/global-setup/global-setup.ts",
  workers: 2,
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  // A spec that needed a retry still fails the CI run, so flakes are fixed
  // instead of accumulating behind a green result.
  failOnFlakyTests: Boolean(process.env.CI),
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      grepInvert: /@exclusive/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mobile",
      grepInvert: /@exclusive/,
      use: { ...devices["iPhone 13"], browserName: "chromium" },
    },
    {
      // Tests that change or count something every other test shares. They
      // wait for both projects above, then run one at a time.
      name: "exclusive",
      grep: /@exclusive/,
      dependencies: ["desktop", "mobile"],
      workers: 1,
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "pnpm build && pnpm start --port 3100",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: local.API_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: local.PUBLISHABLE_KEY,
      SUPABASE_SERVICE_ROLE_KEY: local.SERVICE_ROLE_KEY,
      SITE_URL: "http://127.0.0.1:3100",
    },
  },
});
