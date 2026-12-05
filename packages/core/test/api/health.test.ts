import { describe, expect, it } from "vitest";
import { API_BASE_PATH, HealthResponse } from "../../src/api";

describe("the test API", () => {
  it("answers on the page's own origin", async () => {
    const response = await fetch(`${API_BASE_PATH}/health`);

    expect(response.status).toBe(200);
    expect(HealthResponse.parse(await response.json())).toEqual({ status: "ok" });
  });
});
