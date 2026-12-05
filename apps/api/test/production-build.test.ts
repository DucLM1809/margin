import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { AUTH_PATHS } from "@margin/core/api";
import { describe, expect, it } from "vitest";
import { MAIL_SINK_PATH } from "../src/mail-sink";

const run = promisify(execFile);
const apiDir = fileURLToPath(new URL("..", import.meta.url));

describe("the production build (the Vercel Function)", () => {
  it("serves sign-in but has no mail sink", async () => {
    const dir = await mkdtemp(join(tmpdir(), "margin-api-build-"));
    try {
      const outfile = join(dir, "vercel.mjs");
      await run(process.execPath, ["build.mjs", outfile], { cwd: apiDir });

      const bundle = await readFile(outfile, "utf8");

      expect(bundle).toContain(AUTH_PATHS.magicLink.split("/").at(-1));
      expect(bundle).not.toContain(MAIL_SINK_PATH);
      expect(bundle).not.toMatch(/MailSink/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
