import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// Library tests run in a real browser: real IndexedDB, real OPFS, no fakes.
export default defineConfig({
  // Pre-bundled up front so Vite doesn't reload mid-run when it discovers them.
  optimizeDeps: {
    include: [
      "dexie",
      "fflate",
      "@margin/epub > foliate-js/epub.js",
      "@margin/epub > foliate-js/epubcfi.js",
      "@margin/epub > foliate-js/vendor/zip.js",
    ],
  },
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
