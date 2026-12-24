import { createServer } from "node:net";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { devicesNetwork, devicesProxy } from "./test/support/devices-proxy";

// Library tests run in a real browser: real IndexedDB, real OPFS, no fakes.
// Tests under test/api/ also get a real API on a real Postgres, started by
// test/support/api-server.ts and proxied to the page's own origin at /api,
// as the API is served in production (ADR-0006).

// Read by test/support/api-server.ts in the same process.
const API_PORT_VARIABLE = "MARGIN_TEST_API_PORT";

// A new object per project: Vitest names each project's browser instances in place.
const browser = () => ({
  enabled: true,
  headless: true,
  provider: playwright(),
  instances: [{ browser: "chromium" as const }],
});

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() =>
        typeof address === "object" && address
          ? resolve(address.port)
          : reject(new Error("No port")),
      );
    });
  });
}

export default defineConfig(async () => {
  const apiPort = process.env[API_PORT_VARIABLE] ?? String(await freePort());
  process.env[API_PORT_VARIABLE] = apiPort;
  return {
    // Pre-bundled up front so Vite doesn't reload mid-run when it discovers them.
    optimizeDeps: {
      include: [
        "dexie",
        "fflate",
        "zod",
        "@margin/epub > foliate-js/epub.js",
        "@margin/epub > foliate-js/epubcfi.js",
        "@margin/epub > foliate-js/vendor/zip.js",
        "@margin/pdf > pdfjs-dist",
      ],
    },
    // Each Device of test/support/devices.ts reaches the API at its own path.
    plugins: [devicesNetwork()],
    server: {
      proxy: {
        ...devicesProxy(`http://127.0.0.1:${apiPort}`),
        "/api": `http://127.0.0.1:${apiPort}`,
      },
    },
    test: {
      projects: [
        {
          extends: true,
          test: {
            name: "library",
            include: ["test/**/*.test.ts"],
            exclude: ["test/api/**"],
            browser: browser(),
          },
        },
        {
          extends: true,
          test: {
            name: "library-api",
            include: ["test/api/**/*.test.ts"],
            browser: browser(),
            globalSetup: ["test/support/api-server.ts"],
            // Starting Postgres in Docker can take a while on a cold machine.
            hookTimeout: 120_000,
          },
        },
      ],
    },
  };
});
