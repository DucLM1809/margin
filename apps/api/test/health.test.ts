import { HealthResponse } from "@margin/core/api";
import { describe, expect, it } from "vitest";
import { startTestApi } from "./support/api";

describe("GET /api/v1/health", () => {
  it("answers ok when the database is reachable", async () => {
    const api = await startTestApi();

    const response = await api.fetch("/health");

    expect(response.status).toBe(200);
    expect(HealthResponse.parse(await response.json())).toEqual({ status: "ok" });
  });

  it("answers unavailable when the database is not reachable", async () => {
    // Nothing listens on port 1.
    const api = await startTestApi({ DATABASE_URL: "postgresql://margin@127.0.0.1:1/margin" });

    const response = await api.fetch("/health");

    expect(response.status).toBe(503);
    expect(HealthResponse.parse(await response.json())).toEqual({ status: "unavailable" });
  });

  it("is not served outside the API's base path", async () => {
    const api = await startTestApi();

    const response = await api.fetch("/../health");

    expect(response.status).toBe(404);
  });
});
