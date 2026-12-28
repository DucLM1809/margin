import { expect, test } from "@playwright/test";
import vercel from "../vercel.json" with { type: "json" };

// `pnpm preview` serves the headers in vercel.json, so every spec runs under
// this policy. These check that it is in force.

test(
  "the app's pages forbid eval and other sites' scripts",
  { tag: "@desktop" },
  async ({ page }) => {
    const response = await page.goto("/library");
    const policy = response?.headers()["content-security-policy"];
    const deployed = vercel.headers.flatMap(({ headers }) => headers.map(({ value }) => value));
    expect(deployed).toContain(policy);
    expect(policy).toContain("script-src 'self';");
    expect(policy).not.toContain("unsafe-eval");

    // From a timer, as Playwright's own calls are let through.
    const evalAllowed = await page.evaluate(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            try {
              resolve(eval("true"));
            } catch {
              resolve(false);
            }
          });
        }),
    );
    expect(evalAllowed).toBe(false);
  },
);
