import "reflect-metadata";
import { API_BASE_PATH } from "@margin/core/api";
import type { LoggerService, LogLevel } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "./app.module";
import { Env, parseEnv, ServerEnv, type EnvSource } from "./env";

/** The API app, not yet listening, with every route under `/api/v1`. */
export async function createApi({
  env,
  logger,
}: {
  env: Env;
  logger?: LoggerService | LogLevel[] | false;
}): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register(env),
    new FastifyAdapter(),
    // Throw instead of exiting the process, so a caller sees why.
    { abortOnError: false, ...(logger === undefined ? {} : { logger }) },
  );
  app.setGlobalPrefix(API_BASE_PATH.slice(1));
  return app;
}

/** The API app for an environment, refusing to start if it isn't valid. */
export async function startApi(source: EnvSource): Promise<NestFastifyApplication> {
  return createApi({ env: parseEnv({ schema: Env, source }) });
}

/**
 * A standalone API server for `source` (local runs, the Library tests' real
 * API), listening on its PORT on 127.0.0.1. On Vercel the API runs as a
 * function instead (src/vercel.ts).
 */
export async function serveApi({
  source,
  logger,
}: {
  source: EnvSource;
  logger?: LoggerService | LogLevel[] | false;
}): Promise<NestFastifyApplication> {
  const env = parseEnv({ schema: ServerEnv, source });
  const app = await createApi({ env, ...(logger === undefined ? {} : { logger }) });
  await app.listen({ port: env.PORT, host: "127.0.0.1" });
  return app;
}
