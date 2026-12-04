import { Logger } from "@nestjs/common";
import { createApi } from "./app";
import { parseEnv, ServerEnv } from "./env";

// A standalone API server, for local runs and the Library tests' real API.
// On Vercel the API runs as a function instead (src/vercel.ts).

const logger = new Logger("main");

try {
  const env = parseEnv({ schema: ServerEnv, source: process.env });
  const app = await createApi({ env });
  app.enableShutdownHooks();
  await app.listen({ port: env.PORT, host: "127.0.0.1" });
  logger.log({ message: "listening", url: await app.getUrl() });
} catch (error) {
  logger.error({ message: "the API did not start", error: String(error) });
  process.exitCode = 1;
}
