import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// Library tests run in a real browser: real IndexedDB, real OPFS, no fakes.
export default defineConfig({
  optimizeDeps: { include: ["dexie"] },
  test: {
    include: ["test/**/*.test.ts"],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
    },
  },
});
