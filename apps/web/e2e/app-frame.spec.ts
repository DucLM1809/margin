import { expect, test, type Page } from "@playwright/test";
import { DESKTOP_MIN_WIDTH, isDesktop } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import { mainAction } from "./book-detail-page";
import { importAndOpenDetail } from "./highlighting";
import { firstVisibleLine, lineAfterTurn, visibleLines } from "./visible-lines";

// The app frame: a tab bar below 768 px (the phone artboards), the sidebar from 768 px.

const TABS = ["Library", "Notes", "Settings"] as const;

const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });
const tab = (page: Page, name: (typeof TABS)[number]) =>
  nav(page).getByRole("link", { name, exact: true });
const footer = (page: Page) => page.getByRole("contentinfo");

/** Every tab, with whether it is marked current. */
async function currentTabs(page: Page) {
  return Promise.all(
    TABS.map(async (name) => [name, await tab(page, name).getAttribute("aria-current")] as const),
  );
}

/**
 * Expect the tab bar, with `name` the current tab and no other: at its own
 * page ("page"), or at a page within its section ("true").
 */
async function expectCurrentTab(
  page: Page,
  { name, at = "page" }: { name: (typeof TABS)[number]; at?: "page" | "true" },
) {
  await expect(tab(page, name)).toHaveAttribute("aria-current", at);
  expect(await currentTabs(page)).toEqual(TABS.map((t) => [t, t === name ? at : null]));
}

/** Import the numbered-lines Book and open its detail page; returns the page's path. */
async function openDetail(page: Page): Promise<string> {
  await importAndOpenDetail(page);
  return new URL(page.url()).pathname;
}

test.describe("below 768 px", () => {
  test.beforeEach(({ page }) => {
    test.skip(isDesktop(page), "The phone artboards");
  });

  test("the tab bar goes between Library, Notes and Settings, the current one marked", async ({
    page,
  }) => {
    await page.goto("/library");
    await expect(nav(page).getByRole("link")).toHaveText(TABS);
    await expectCurrentTab(page, { name: "Library" });
    // No sidebar: its Notes link has the longer name.
    await expect(page.getByRole("link", { name: "Notes & highlights" })).toHaveCount(0);

    await tab(page, "Notes").click();
    await expect(page).toHaveURL("/notes");
    await expectCurrentTab(page, { name: "Notes" });

    await tab(page, "Settings").click();
    await expect(page).toHaveURL("/settings");
    await expectCurrentTab(page, { name: "Settings" });

    await tab(page, "Library").click();
    await expect(page).toHaveURL("/library");
    await expectCurrentTab(page, { name: "Library" });
  });

  test("the tab bar sits at the bottom of the window, its tabs at least 44 px", async ({
    page,
  }) => {
    await page.goto("/settings");
    const viewport = page.viewportSize();
    const bar = await nav(page).boundingBox();
    expect(bar).not.toBeNull();
    expect(Math.round((bar?.y ?? 0) + (bar?.height ?? 0))).toBe(viewport?.height);
    for (const name of TABS) {
      const box = await tab(page, name).boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    // The bar keeps clear of the home indicator and the rounded corners.
    const padding = await nav(page).evaluate((el) => el.style.cssText);
    expect(padding).toContain("env(safe-area-inset-bottom)");
  });

  test("Book detail and Finished mark Library; the reader and Search have no tab bar", async ({
    page,
  }) => {
    const detail = await openDetail(page);
    await expectCurrentTab(page, { name: "Library", at: "true" });

    await page.getByRole("button", { name: "Mark as finished" }).click();
    await expect(page).toHaveURL(`${detail}/finished`);
    await expectCurrentTab(page, { name: "Library", at: "true" });

    await page.goto(detail);
    await mainAction(page).click();
    await expect(footer(page)).toContainText("Page ");
    await expect(nav(page)).toHaveCount(0);

    await page.getByRole("button", { name: "Search in book" }).click();
    await expect(page.getByRole("dialog", { name: "Search in book" })).toBeVisible();
    await expect(nav(page)).toHaveCount(0);
  });

  test("the views with the tab bar have no serious axe-core issues", async ({ page }) => {
    await openDetail(page);
    await expectNoSeriousAxeIssues(page);
    await page.getByRole("button", { name: "Mark as finished" }).click();
    await expect(page).toHaveURL(/\/finished$/);
    await expectNoSeriousAxeIssues(page);
    for (const path of ["/library", "/notes", "/settings"]) {
      await page.goto(path);
      await expect(nav(page)).toBeVisible();
      await expectNoSeriousAxeIssues(page);
    }
  });
});

test.describe("from 768 px", () => {
  test.beforeEach(({ page }) => {
    test.skip(!isDesktop(page), "The desktop artboards");
  });

  test("the sidebar navigates as before, with no tab bar", async ({ page }) => {
    await page.goto("/library");
    await expect(nav(page).getByRole("link")).toHaveText([
      "Library",
      "Notes & highlights",
      "Settings",
    ]);
    await expect(page.getByRole("complementary")).toBeVisible();
  });
});

test.describe("resizing across 768 px", () => {
  // Sets its own window widths.
  test.beforeEach(() => {
    test.skip(test.info().project.name !== "desktop", "Sets its own window width");
  });

  test("keeps the route and what the view holds", async ({ page }) => {
    await page.setViewportSize({ width: DESKTOP_MIN_WIDTH, height: 900 });
    // The search field shows once the library holds a Book.
    await openDetail(page);
    await page.goto("/library");
    const search = page.getByRole("searchbox", { name: "Search titles and authors" });
    await search.fill("fox");

    await page.setViewportSize({ width: DESKTOP_MIN_WIDTH - 1, height: 900 });
    await expectCurrentTab(page, { name: "Library" });
    await expect(page).toHaveURL("/library");
    await expect(search).toHaveValue("fox");

    await page.setViewportSize({ width: DESKTOP_MIN_WIDTH, height: 900 });
    await expect(page.getByRole("complementary")).toBeVisible();
    await expect(page).toHaveURL("/library");
    await expect(search).toHaveValue("fox");
  });

  test("keeps a confirm open on Book detail", async ({ page }) => {
    await page.setViewportSize({ width: DESKTOP_MIN_WIDTH, height: 900 });
    const detail = await openDetail(page);
    await page.getByRole("button", { name: "Remove from library" }).click();
    const confirm = page.getByRole("group", { name: /^Remove Numbered Lines/ });
    await expect(confirm).toBeVisible();

    await page.setViewportSize({ width: DESKTOP_MIN_WIDTH - 1, height: 900 });
    await expectCurrentTab(page, { name: "Library", at: "true" });
    await expect(page).toHaveURL(detail);
    await expect(confirm).toBeVisible();

    await page.setViewportSize({ width: DESKTOP_MIN_WIDTH, height: 900 });
    await expect(page.getByRole("complementary")).toBeVisible();
    await expect(confirm).toBeVisible();
  });

  test("keeps the Reading position", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    const detail = await openDetail(page);
    await mainAction(page).click();
    await expect(footer(page)).toContainText("Page ");
    let line = await firstVisibleLine(page);
    for (let turn = 0; turn < 3; turn++) {
      await page.keyboard.press("ArrowRight");
      line = await lineAfterTurn(page, line);
    }
    const reading = new URL(page.url()).pathname;
    expect(reading).not.toBe(detail);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => (await visibleLines(page)).map(({ n }) => n)).toContain(line);
    await expect(page).toHaveURL(reading);

    await page.setViewportSize({ width: 1024, height: 900 });
    await expect.poll(async () => (await visibleLines(page)).map(({ n }) => n)).toContain(line);
    await expect(page).toHaveURL(reading);
  });
});
