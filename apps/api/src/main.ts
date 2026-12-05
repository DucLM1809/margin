import { Logger } from "@nestjs/common";
import { serveApi } from "./app";
import { mailSink } from "./mail-sink";

// The API on its own, for local runs. Sign-in links go to the mail sink
// (GET /api/v1/test/sign-in-links?email=) instead of email. On Vercel it
// runs as a function instead (src/vercel.ts).

const logger = new Logger("main");

try {
  const sink = mailSink();
  const app = await serveApi({
    source: process.env,
    mailer: sink.mailer,
    modules: [sink.module],
  });
  app.enableShutdownHooks();
  logger.log({ message: "listening", url: await app.getUrl() });
} catch (error) {
  logger.error({ message: "the API did not start", error });
  process.exitCode = 1;
}
