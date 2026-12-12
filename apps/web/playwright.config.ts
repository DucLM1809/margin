import { defineConfig, devices } from "@playwright/test";

// Runs against the production build so the service worker (offline) is real,
// with a real API (apps/api, on its own Postgres) proxied on the app's origin
// at /api, as Vercel serves it. Its sign-in links go to the mail sink.

const API_PORT = 4174;
const API_URL = `http://127.0.0.1:${API_PORT}`;
const APP_URL = "http://localhost:4173";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // A CI runner has 4 CPUs; Playwright's default there is half of them.
  workers: process.env.CI ? 4 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: APP_URL, trace: "retain-on-failure" },
  // Which artboards a test runs on is decided here, not in test bodies. A test
  // runs on desktop and phone unless tagged: @desktop runs on desktop only,
  // @phone on phone only (as does every phone-*.spec.ts), and @narrow also on
  // phone-width.
  projects: [
    {
      name: "desktop",
      testIgnore: /phone-[\w-]+\.spec\.ts$/,
      grepInvert: /@phone\b/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      // The narrowest window, with a mouse.
      name: "phone-width",
      grep: /@narrow\b/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 780 } },
    },
    {
      // The phone artboards' size (390 × 844), a phone's user agent and touch.
      name: "phone",
      grepInvert: /@desktop\b/,
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: [
    {
      // Node itself, so stopping it stops the API (and its database).
      command: "node --import tsx test/support/serve.ts",
      cwd: "../api",
      env: { PORT: String(API_PORT), APP_URL },
      url: `${API_URL}/api/v1/health`,
      // Starting Postgres in Docker can take a while on a cold machine.
      timeout: 180_000,
      reuseExistingServer: !process.env.CI,
      gracefulShutdown: { signal: "SIGTERM", timeout: 15_000 },
    },
    {
      // CI builds once beforehand (turbo e2e depends on build); locally build here.
      command: process.env.CI ? "pnpm preview" : "pnpm build && pnpm preview",
      env: { MARGIN_API_URL: API_URL },
      url: APP_URL,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
