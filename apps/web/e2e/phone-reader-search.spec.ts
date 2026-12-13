import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeIssues } from "./axe";
import { importAndOpen } from "./library";
import { choose } from "./reading-controls";

// The phone artboard ReaderSearch, below 768 px: Search in book as a
// full-screen view, its empty and no-match states, and results in rows.

const THEMES = ["Day", "Paper", "Night"] as const;

const searchDialog = (page: Page) => page.getByRole("dialog", { name: "Search in book" });
const field = (page: Page) => page.getByRole("combobox", { name: /^Search in / });
const results = (page: Page) => page.getByRole("option");

async function pickTheme(page: Page, theme: (typeof THEMES)[number]) {
  await page.getByRole("button", { name: "Text and theme" }).click();
  await choose(page, { setting: "Theme", option: theme });
  await page.getByRole("button", { name: "Close text and theme" }).click();
}

async function openSearch(page: Page) {
  await page.getByRole("button", { name: "Search in book" }).click();
  await expect(field(page)).toBeFocused();
}

test.beforeEach(async ({ page }) => {
  await importAndOpen(page);
});

test("search fills the screen, with the field beside back and the empty state under it", async ({
  page,
}) => {
  await openSearch(page);

  const dialog = searchDialog(page);
  const box = await dialog.boundingBox();
  expect(box?.width).toBe(page.viewportSize()?.width);
  expect(box?.height).toBe(page.viewportSize()?.height);
  // Back and the field share the top row.
  const back = await dialog.getByRole("button", { name: "Back to book" }).boundingBox();
  const fieldBox = await field(page).boundingBox();
  if (!back || !fieldBox) throw new Error("No back or field");
  expect(Math.abs(back.y + back.height / 2 - (fieldBox.y + fieldBox.height / 2))).toBeLessThan(4);
  await expect(dialog.getByRole("heading", { name: "Search in book" })).not.toBeInViewport();

  await expect(dialog.getByText("Find a word or a name")).toBeVisible();
  await expect(dialog.getByText("Results show the sentence around each match.")).toBeVisible();
});

test("a query that matches nothing says so", async ({ page }) => {
  await openSearch(page);
  await field(page).fill("zzqx");

  await expect(searchDialog(page).getByText("Nothing in this book")).toBeVisible();
  await expect(
    searchDialog(page).getByText("Check the spelling, or try a single word."),
  ).toBeVisible();
  await expect(results(page)).toHaveCount(0);
});

test("results show their place and context, and one jumps to its Screen with the match marked", async ({
  page,
}) => {
  await openSearch(page);
  await field(page).fill("line 150. the");

  await expect(searchDialog(page).getByRole("status")).toHaveText("1 result");
  const result = results(page).first();
  await expect(result).toContainText(/ · Page \d+/);
  await expect(result).toContainText("Line 150. The quick brown fox jumps over the lazy dog.");
  await expect(result.locator("mark")).toHaveText("Line 150. The");

  await result.click();
  await expect(searchDialog(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Back to results" })).toBeVisible();
  await page.getByRole("button", { name: "Back to results" }).click();
  await expect(results(page).first()).toContainText("Line 150. The");
});

for (const theme of THEMES) {
  test(`search has no serious accessibility issues in ${theme}`, async ({ page }) => {
    await pickTheme(page, theme);
    await openSearch(page);
    await expectNoSeriousAxeIssues(page);

    await field(page).fill("zzqx");
    await expect(searchDialog(page).getByText("Nothing in this book")).toBeVisible();
    await expectNoSeriousAxeIssues(page);

    await field(page).fill("line 15");
    await expect(results(page).first()).toBeVisible();
    await expectNoSeriousAxeIssues(page);
  });
}
