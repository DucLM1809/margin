import { defineConfig } from "vitest/config";

// The API over real HTTP, on a real, migrated Postgres.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    globalSetup: ["test/support/global-setup.ts"],
    // Starting Postgres in Docker can take a while on a cold machine.
    hookTimeout: 120_000,
  },
});
