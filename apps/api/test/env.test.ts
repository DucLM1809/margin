import { describe, expect, it } from "vitest";
import { startApi } from "../src/app";

describe("starting the API", () => {
  it("refuses to start without DATABASE_URL", async () => {
    await expect(startApi({})).rejects.toThrow(/DATABASE_URL/);
  });

  it("refuses a DATABASE_URL that isn't a Postgres URL, without echoing it", async () => {
    const secret = "mysql://user:hunter2@db.example.com/margin";

    const started = startApi({ DATABASE_URL: secret });

    await expect(started).rejects.toThrow(/DATABASE_URL/);
    await expect(started).rejects.not.toThrow(/hunter2/);
  });
});
