import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function expectNoSeriousAxeIssues(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

async function expectEmptyLibrary(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
  await expect(page.getByText("No books yet")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Drop .epub files here" })).toBeVisible();
}

test("opens to an empty library", async ({ page }) => {
  await page.goto("/library");

  await expect(page).toHaveURL("/library");
  await expectEmptyLibrary(page);
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Library" }),
  ).toHaveAttribute("aria-current", "page");
});

test("shows the splash while the library opens", async ({ page }) => {
  // Hold the library's file storage open so the splash stays on screen.
  await page.addInitScript(() => {
    navigator.storage.getDirectory = () => new Promise(() => {});
  });

  await page.goto("/");

  await expect(page.getByRole("status")).toHaveText("Opening your library");
  await expect(page.getByText("Margin", { exact: true })).toBeVisible();
  await expectNoSeriousAxeIssues(page);
});

test("empty library has no serious accessibility issues", async ({ page }) => {
  await page.goto("/library");
  await expectEmptyLibrary(page);

  await expectNoSeriousAxeIssues(page);
});

test("empty library fits the window without sideways scrolling", async ({ page }) => {
  await page.goto("/library");
  await expectEmptyLibrary(page);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("opens with the network off after one visit", async ({ page, context }) => {
  await page.goto("/library");
  await expectEmptyLibrary(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await context.setOffline(true);
  await page.reload();

  await expectEmptyLibrary(page);
});

test("opens from the start page with the network off after one visit", async ({
  page,
  context,
}) => {
  // The first launch shows the welcome; the next goes straight to the library.
  await page.goto("/");
  await expect(page).toHaveURL("/welcome");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await context.setOffline(true);
  await page.goto("/");

  await expect(page).toHaveURL("/library");
  await expectEmptyLibrary(page);
});

test("page title and manifest come from the message catalog", async ({ page }) => {
  await page.goto("/library");

  await expect(page).toHaveTitle("Margin");
  const manifest: unknown = await (await page.request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({
    name: "Margin",
    description: "Your books, read your way, with room in the margin.",
  });
});

test("loads no fonts from Google", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => {
    if (/fonts\.(googleapis|gstatic)\.com/.test(request.url())) external.push(request.url());
  });

  await page.goto("/library");
  await expectEmptyLibrary(page);
  await page.evaluate(() => document.fonts.ready);

  expect(external).toEqual([]);
});
