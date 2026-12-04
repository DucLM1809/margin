import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { API_BASE_PATH } from "../../src/api";

const apiDir = fileURLToPath(new URL("../../../../apps/api", import.meta.url));

/** The port the test API listens on, chosen by vitest.config.ts. */
const API_PORT_VARIABLE = "MARGIN_TEST_API_PORT";

/**
 * Vitest global setup: start a real API process (apps/api) on a real,
 * migrated Postgres, and stop both after the run. Library tests reach it on
 * their own origin at /api/v1, through the test server's proxy.
 */
export default async function setup() {
  const port = process.env[API_PORT_VARIABLE];
  if (!port) throw new Error(`${API_PORT_VARIABLE} is not set`);
  const api = spawn("pnpm", ["exec", "tsx", "test/support/serve.ts"], {
    cwd: apiDir,
    env: { ...process.env, PORT: port },
    stdio: "inherit",
  });
  const exited = new Promise<never>((_, reject) => {
    api.once("exit", (code) => reject(new Error(`The test API exited with ${code}`)));
  });
  await Promise.race([untilHealthy(`http://127.0.0.1:${port}${API_BASE_PATH}/health`), exited]);
  return async () => {
    api.removeAllListeners("exit");
    const stopped = new Promise((resolve) => api.once("exit", resolve));
    api.kill("SIGTERM");
    await stopped;
  };
}

async function untilHealthy(url: string): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const ok = await fetch(url).then(
      (response) => response.ok,
      () => false,
    );
    if (ok) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`The test API did not answer at ${url}`);
}
