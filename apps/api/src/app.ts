import "reflect-metadata";
import { API_BASE_PATH } from "@margin/core/api";
import type { DynamicModule, LoggerService, LogLevel } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "./app.module";
import { systemClock, type Clock } from "./clock";
import { DeployedEnv, parseEnv, ServerEnv, vercelAppUrl, type Env, type EnvSource } from "./env";
import { resendMailer, type Mailer } from "./mail";

type Logger = LoggerService | LogLevel[] | false;

/** The API app, not yet listening, with every route under `/api/v1`. */
export async function createApi({
  env,
  mailer,
  clock = systemClock,
  modules = [],
  trustedProxies = 0,
  logger,
}: {
  env: Env;
  mailer: Mailer;
  clock?: Clock;
  /** More modules, such as the test-only mail sink. */
  modules?: DynamicModule[];
  /**
   * How many proxies in front of the API to trust for the client's IP
   * address (X-Forwarded-For): 1 behind Vercel's, which sets it; none
   * elsewhere. Addresses a client wrote further left are never believed.
   */
  trustedProxies?: 0 | 1;
  logger?: Logger;
}): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register({ env, mailer, clock, modules }),
    new FastifyAdapter({
      // Hop 0 is the proxy that connected; trusting it takes the address it saw.
      trustProxy: (_address: string, hop: number) => hop < trustedProxies,
    }),
    // Throw instead of exiting the process, so a caller sees why.
    { abortOnError: false, ...(logger === undefined ? {} : { logger }) },
  );
  app.setGlobalPrefix(API_BASE_PATH.slice(1));
  return app;
}

/**
 * The API as deployed on Vercel, sending email through Resend, refusing to
 * start if its environment isn't valid. Sign-in links open APP_URL, or this
 * deployment when it isn't set.
 */
export async function startApi(source: EnvSource): Promise<NestFastifyApplication> {
  const env = parseEnv({
    schema: DeployedEnv,
    source: { APP_URL: vercelAppUrl(source), ...definedIn(source) },
  });
  return createApi({
    env,
    mailer: resendMailer({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM }),
    trustedProxies: 1,
  });
}

/**
 * A standalone API server for `source` (local runs, the Library and web app
 * tests' real API), listening on its PORT on 127.0.0.1. On Vercel the API
 * runs as a function instead (src/vercel.ts).
 */
export async function serveApi({
  source,
  mailer,
  modules = [],
  logger,
}: {
  source: EnvSource;
  mailer: Mailer;
  modules?: DynamicModule[];
  logger?: Logger;
}): Promise<NestFastifyApplication> {
  const env = parseEnv({ schema: ServerEnv, source });
  const app = await createApi({
    env,
    mailer,
    modules,
    ...(logger === undefined ? {} : { logger }),
  });
  await app.listen({ port: env.PORT, host: "127.0.0.1" });
  return app;
}

/** The variables of `source` that are set, so a default isn't overwritten by an unset one. */
function definedIn(source: EnvSource): EnvSource {
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined));
}
