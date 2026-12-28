import { expect, test } from "@playwright/test";
import path from "node:path";
import vercel from "../vercel.json" with { type: "json" };
import { importBooks, openBook, TIME_MACHINE } from "./library";
import { turnPage } from "./reader-page";

const TEXT_PDF = path.resolve(import.meta.dirname, "../../../fixtures/pdf/text-with-outline.pdf");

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

test("an EPUB and a PDF import, open and turn Pages without breaking the policy", async ({
  page,
}) => {
  const refused: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) refused.push(message.text());
  });
  // A refusal the app catches, such as eval in a try block, only raises this event.
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.log(`Content Security Policy: ${event.effectiveDirective} ${event.blockedURI}`);
    });
  });
  await importBooks(page, [TIME_MACHINE, TEXT_PDF]);

  for (const title of ["The Time Machine", "Frankenstein"]) {
    await page.goto("/library");
    await openBook(page, title);
    await turnPage(page);
  }

  expect(refused).toEqual([]);
});
