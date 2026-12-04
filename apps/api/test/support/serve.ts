import { Logger } from "@nestjs/common";
import { createApi } from "../../src/app";
import { parseEnv, ServerEnv } from "../../src/env";
import { startTestDatabase } from "./postgres";

// A real API process on its own migrated Postgres, for tests outside this
// package (the Library tests in packages/core). Listens on PORT; SIGTERM
// stops the API and the database.

const logger = new Logger("test-api");
const database = await startTestDatabase();
const env = parseEnv({ schema: ServerEnv, source: { ...process.env, DATABASE_URL: database.url } });
const app = await createApi({ env, logger: ["error", "warn"] });
await app.listen({ port: env.PORT, host: "127.0.0.1" });
logger.log({ message: "listening", url: await app.getUrl() });

process.once("SIGTERM", () => {
  void (async () => {
    await app.close();
    await database.stop();
    process.exit(0);
  })();
});
