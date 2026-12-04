import { Logger } from "@nestjs/common";
import { serveApi } from "../../src/app";
import { startTestDatabase } from "./postgres";

// A real API process on its own migrated Postgres, for tests outside this
// package (the Library tests in packages/core). Listens on PORT; SIGTERM
// stops the API and the database.

const logger = new Logger("test-api");
const database = await startTestDatabase();
const app = await serveApi({
  source: { ...process.env, DATABASE_URL: database.url },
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
