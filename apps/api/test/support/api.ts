import { API_BASE_PATH } from "@margin/core/api";
import { inject, onTestFinished } from "vitest";
import { createApi } from "../../src/app";
import type { Env } from "../../src/env";

/** A running API over real HTTP, closed when the test finishes. */
export interface TestApi {
  /** `path` is relative to the API's base path, such as `/health`. */
  fetch(path: string, init?: RequestInit): Promise<Response>;
}

/** Start the API on a free port against the run's database, or `env`. */
export async function startTestApi(
  env: Env = { DATABASE_URL: inject("databaseUrl") },
): Promise<TestApi> {
  const app = await createApi({ env, logger: false });
  await app.listen({ port: 0, host: "127.0.0.1" });
  onTestFinished(() => app.close());
  const base = await app.getUrl();
  return { fetch: (path, init) => fetch(`${base}${API_BASE_PATH}${path}`, init) };
}
