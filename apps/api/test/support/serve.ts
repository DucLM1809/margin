import { randomBytes } from "node:crypto";
import { Logger } from "@nestjs/common";
import { serveApi } from "../../src/app";
import { mailSink } from "../../src/mail-sink";
import { startTestDatabase } from "./postgres";

// A real API process on its own migrated Postgres, for tests outside this
// package (the Library tests in packages/core, the web app's Playwright
// tests). Listens on PORT; sign-in links open APP_URL and go to the mail
// sink. SIGTERM stops the API and the database.

const logger = new Logger("test-api");
const database = await startTestDatabase();
const sink = mailSink();
const app = await serveApi({
  source: {
    AUTH_SECRET: randomBytes(32).toString("base64url"),
    APP_URL: "http://localhost",
    // Every test signs in from this one machine.
    MAGIC_LINKS_PER_IP: "100000",
    ...process.env,
    DATABASE_URL: database.url,
  },
  mailer: sink.mailer,
  modules: [sink.module],
  logger: ["error", "warn"],
});
logger.log({ message: "listening", url: await app.getUrl() });

process.once("SIGTERM", () => {
  void (async () => {
    await app.close();
    await database.stop();
    process.exit(0);
  })();
});
