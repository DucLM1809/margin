import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";

const run = promisify(execFile);
const apiDir = fileURLToPath(new URL("../..", import.meta.url));

/** A real, migrated Postgres database for one test run. */
export interface TestDatabase {
  url: string;
  stop(): Promise<void>;
}

/**
 * Start a database for tests and apply every migration with `migrate deploy`,
 * as a deploy does. In CI, TEST_DATABASE_URL names a Postgres service and each
 * run gets its own database on it; locally, Testcontainers starts Postgres in
 * Docker.
 */
export async function startTestDatabase(): Promise<TestDatabase> {
  const server = process.env["TEST_DATABASE_URL"];
  const database = server ? await createDatabaseOn(server) : await startContainer();
  await run("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: database.url },
  });
  return database;
}

async function startContainer(): Promise<TestDatabase> {
  const container = await new PostgreSqlContainer("postgres:17-alpine").start();
  return {
    url: container.getConnectionUri(),
    stop: async () => {
      await container.stop();
    },
  };
}

async function createDatabaseOn(serverUrl: string): Promise<TestDatabase> {
  const name = `margin_test_${randomUUID().replaceAll("-", "")}`;
  const admin = async (sql: string) => {
    const client = new pg.Client({ connectionString: serverUrl });
    await client.connect();
    try {
      await client.query(sql);
    } finally {
      await client.end();
    }
  };
  await admin(`CREATE DATABASE ${name}`);
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    stop: () => admin(`DROP DATABASE ${name} WITH (FORCE)`),
  };
}
