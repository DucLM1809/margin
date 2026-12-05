import { defineConfig } from "prisma/config";

// The URL is only needed by migrate commands, which get DATABASE_URL from the
// caller (the test setup, CI or the deploy workflow). `prisma generate` runs
// at install time without one.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env["DATABASE_URL"] ?? "" },
});
