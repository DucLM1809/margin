import { Logger } from "@nestjs/common";
import { serveApi } from "./app";

// The API on its own, for local runs. On Vercel it runs as a function
// instead (src/vercel.ts).

const logger = new Logger("main");

try {
  const app = await serveApi({ source: process.env });
  app.enableShutdownHooks();
  logger.log({ message: "listening", url: await app.getUrl() });
} catch (error) {
  logger.error({ message: "the API did not start", error });
  process.exitCode = 1;
}
