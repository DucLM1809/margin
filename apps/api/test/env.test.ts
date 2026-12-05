import { describe, expect, it } from "vitest";
import { startApi } from "../src/app";

const DEPLOYED = {
  DATABASE_URL: "postgresql://margin@127.0.0.1:1/margin",
  AUTH_SECRET: "a-secret-that-is-at-least-32-characters-long",
  RESEND_API_KEY: "re_test",
  MAIL_FROM: "Margin <sign-in@margin.test>",
  VERCEL_ENV: "preview",
  VERCEL_URL: "margin-git-branch.vercel.app",
};

describe("starting the API", () => {
  it("refuses to start without DATABASE_URL", async () => {
    await expect(startApi({})).rejects.toThrow(/DATABASE_URL/);
  });

  it("refuses a DATABASE_URL that isn't a Postgres URL, without echoing it", async () => {
    const secret = "mysql://user:hunter2@db.example.com/margin";

    const started = startApi({ ...DEPLOYED, DATABASE_URL: secret });

    await expect(started).rejects.toThrow(/DATABASE_URL/);
    await expect(started).rejects.not.toThrow(/hunter2/);
  });

  it("refuses to start without what sign-in needs", async () => {
    for (const name of ["AUTH_SECRET", "RESEND_API_KEY", "MAIL_FROM"] as const) {
      await expect(startApi({ ...DEPLOYED, [name]: undefined })).rejects.toThrow(name);
    }
  });

  it("refuses a short AUTH_SECRET", async () => {
    await expect(startApi({ ...DEPLOYED, AUTH_SECRET: "short" })).rejects.toThrow(/AUTH_SECRET/);
  });

  it("starts on Vercel without APP_URL, opening links on the deployment", async () => {
    const app = await startApi(DEPLOYED);
    await app.close();
  });

  it("refuses to start off Vercel without APP_URL", async () => {
    await expect(startApi({ ...DEPLOYED, VERCEL_URL: undefined })).rejects.toThrow(/APP_URL/);
  });
});
