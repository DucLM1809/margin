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
  // Node itself, not a `pnpm exec` wrapper: a signal to a wrapper doesn't
  // reach the server under it. Its own process group, so teardown can stop
  // everything it started. Piped, not inherited, output: a stray process
  // must not hold the test runner's stdout open (Turborepo waits for it).
  const api = spawn(process.execPath, ["--import", "tsx", "test/support/serve.ts"], {
    cwd: apiDir,
    env: { ...process.env, PORT: port },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  api.stdout.on("data", (chunk: Buffer) => process.stderr.write(chunk));
  api.stderr.on("data", (chunk: Buffer) => process.stderr.write(chunk));
  const exited = new Promise<never>((_, reject) => {
    api.once("exit", (code) => reject(new Error(`The test API exited with ${code}`)));
  });
  const stop = async () => {
    api.removeAllListeners("exit");
    if (api.exitCode !== null || api.signalCode !== null || api.pid === undefined) return;
    const pid = api.pid;
    const stopped = new Promise((resolve) => api.once("exit", resolve));
    process.kill(-pid, "SIGTERM");
    const forced = setTimeout(() => process.kill(-pid, "SIGKILL"), 15_000);
    await stopped;
    clearTimeout(forced);
  };
  try {
    await Promise.race([untilHealthy(`http://127.0.0.1:${port}${API_BASE_PATH}/health`), exited]);
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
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
