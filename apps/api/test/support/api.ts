import { randomInt } from "node:crypto";
import { API_BASE_PATH } from "@margin/core/api";
import { inject, onTestFinished } from "vitest";
import { createApi } from "../../src/app";
import type { Clock } from "../../src/clock";
import type { Env } from "../../src/env";
import { mailSink, type MailSink } from "../../src/mail-sink";

/** A running API over real HTTP, closed when the test finishes. */
export interface TestApi {
  /** `path` is relative to the API's base path, such as `/health`. */
  fetch(path: string, init?: RequestInit): Promise<Response>;
  /** The sign-in links the API has sent, by address. */
  sink: MailSink;
  /** The API's clock, which only moves when the test moves it. */
  clock: TestClock;
}

/** A clock that stands still until a test moves it on. */
export interface TestClock extends Clock {
  advance(ms: number): void;
}

/**
 * A clock starting at a random hour of the coming century, so tests sharing
 * the run's database don't share rate-limit windows.
 */
export function testClock(): TestClock {
  const hours = 100 * 365 * 24;
  let now = Date.UTC(2027, 0, 1) + randomInt(hours) * 60 * 60 * 1000;
  return {
    now: () => new Date(now),
    advance: (ms) => {
      now += ms;
    },
  };
}

/** Where the test API's sign-in links open the web app. */
export const TEST_APP_URL = "https://margin.test";

/** A valid environment on the run's database; `env` overrides any part. */
export function testEnv(env: Partial<Env> = {}): Env {
  return {
    DATABASE_URL: inject("databaseUrl"),
    AUTH_SECRET: "test-secret-that-is-at-least-32-characters-long",
    APP_URL: TEST_APP_URL,
    MAGIC_LINKS_PER_ADDRESS: 5,
    MAGIC_LINKS_PER_IP: 1_000,
    ...env,
  };
}

/**
 * Start the API on a free port against the run's database, with `env`
 * overriding any part, trusting `trustedProxies` proxies in front of it.
 */
export async function startTestApi(
  env: Partial<Env> = {},
  { trustedProxies = 0 }: { trustedProxies?: 0 | 1 } = {},
): Promise<TestApi> {
  const sink = mailSink();
  const clock = testClock();
  const app = await createApi({
    env: testEnv(env),
    mailer: sink.mailer,
    modules: [sink.module],
    clock,
    trustedProxies,
    logger: false,
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  onTestFinished(() => app.close());
  const base = await app.getUrl();
  return {
    fetch: (path, init) => fetch(`${base}${API_BASE_PATH}${path}`, init),
    sink: sink.sink,
    clock,
  };
}
