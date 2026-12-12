import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeIssues } from "./axe";
import { bookFrame, wordsBox } from "./highlighting";
import { importAndOpen } from "./library";
import { distance, fromHex, pixelsIn } from "./pixels";

const searchButton = (page: Page) => page.getByRole("button", { name: "Search in book" });
const searchDialog = (page: Page) => page.getByRole("dialog", { name: "Search in book" });
const field = (page: Page) => page.getByRole("combobox", { name: /^Search in / });
const results = (page: Page) => page.getByRole("option");

/** Numbers of the numbered-lines lines on screen; empty while a section is swapped in. */
async function linesOnScreen(page: Page): Promise<number[]> {
  try {
    const area = await page.getByRole("main").boundingBox();
    const frame = await bookFrame(page);
    const frameBox = await (await frame.frameElement()).boundingBox();
    if (!area || !frameBox) return [];
    const lines = await frame.evaluate(() =>
      [...document.querySelectorAll("p[id^='line-']")].map((p) => {
        const rect = p.getBoundingClientRect();
        return { n: Number(p.id.slice("line-".length)), x: (rect.left + rect.right) / 2 };
      }),
    );
    return lines
      .filter(({ x }) => frameBox.x + x > area.x && frameBox.x + x < area.x + area.width)
      .map(({ n }) => n);
  } catch {
    return [];
  }
}

/** Whether the orange selection outline is drawn around some words of a numbered line. */
async function outlined(page: Page, target: { line: number; words: string }): Promise<boolean> {
  const line = await page
    .locator("[data-reader-theme]")
    .first()
    .evaluate((el) => getComputedStyle(el).getPropertyValue("--reader-selection-line").trim());
  const box = await wordsBox(page, target);
  const pixels = await pixelsIn(page, {
    x: box.x - 3,
    y: box.y - 3,
    width: box.width + 6,
    height: box.height + 6,
  });
  return pixels.some((pixel) => distance(pixel, fromHex(line)) < 40);
}

async function openSearch(page: Page) {
  await searchButton(page).click();
  await expect(page).toHaveURL(/\/read\/[\w-]+\/search$/);
  await expect(field(page)).toBeFocused();
}

/** Search for line 300's opening, jump to it with the keyboard, and wait for it to show. */
async function jumpToLine300(page: Page) {
  await openSearch(page);
  await field(page).fill("line 300. the");
  await expect(results(page)).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(results(page).first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect.poll(() => linesOnScreen(page)).toContain(300);
}

const LINE_300 = { line: 300, words: "Line 300. The" };

test.beforeEach(async ({ page }) => {
  await importAndOpen(page);
});

test("search opens from the top bar on its empty state", async ({ page }) => {
  await openSearch(page);

  await expect(searchDialog(page)).toContainText("Find a word or a name");
  await expectNoSeriousAxeIssues(page);
});

test("search starts at 2 characters", async ({ page }) => {
  await openSearch(page);

  await field(page).fill("f");
  await expect(searchDialog(page)).toContainText("Find a word or a name");
  await expect(results(page)).toHaveCount(0);

  await field(page).fill("fo");
  await expect(results(page)).not.toHaveCount(0);
});

test("a query that matches nothing says to check the spelling", async ({ page }) => {
  await openSearch(page);

  await field(page).fill("zebra crossing");

  await expect(searchDialog(page)).toContainText("Check the spelling, or try a single word.");
  await expect(results(page)).toHaveCount(0);
  await expectNoSeriousAxeIssues(page);
});

test("a common word shows the first 200 results, saying so", async ({ page }) => {
  await openSearch(page);

  await field(page).fill("THE QUICK");

  await expect(results(page)).toHaveCount(200);
  await expect(searchDialog(page).getByRole("status")).toContainText("showing first 200");
});

test("each result shows its chapter, Page and context, with the match marked", async ({ page }) => {
  await openSearch(page);

  await field(page).fill("line 300. the");

  const result = results(page).first();
  await expect(result).toContainText(/ · Page \d+/);
  await expect(result).toContainText("Line 300. The quick brown fox jumps over the lazy dog.");
  await expect(result.locator("mark")).toHaveText("Line 300. The");
  await expect(searchDialog(page).getByRole("status")).toHaveText("1 result");
  await expectNoSeriousAxeIssues(page);
});

test("jumping to a result shows its Screen with the Search match marked, until the next Page turn", async ({
  page,
}) => {
  await jumpToLine300(page);

  await expect.poll(() => outlined(page, LINE_300)).toBe(true);

  await page.keyboard.press("ArrowRight");
  await expect.poll(() => linesOnScreen(page)).not.toContain(300);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => linesOnScreen(page)).toContain(300);
  await expect.poll(() => outlined(page, LINE_300)).toBe(false);
  await expect(page.getByRole("button", { name: "Back to results" })).toBeHidden();
});

test("a result can be picked with the pointer", async ({ page }) => {
  await openSearch(page);
  await field(page).fill("line 150. the");

  await results(page).first().click();

  await expect.poll(() => linesOnScreen(page)).toContain(150);
  await expect.poll(() => outlined(page, { line: 150, words: "Line 150. The" })).toBe(true);
});

test("going back to the results clears the Search match", async ({ page }) => {
  await jumpToLine300(page);
  await expect.poll(() => outlined(page, LINE_300)).toBe(true);

  await page.getByRole("button", { name: "Back to results" }).click();

  await expect(field(page)).toHaveValue("line 300. the");
  await expect(results(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Back to book" }).click();
  await expect(searchDialog(page)).toBeHidden();
  await expect.poll(() => linesOnScreen(page)).toContain(300);
  await expect.poll(() => outlined(page, LINE_300)).toBe(false);
});

test("going back to the results with the browser clears the Search match", async ({ page }) => {
  await jumpToLine300(page);
  await expect.poll(() => outlined(page, LINE_300)).toBe(true);

  await page.goBack();
  await expect(results(page)).toHaveCount(1);
  await page.goForward();

  await expect(searchDialog(page)).toBeHidden();
  await expect.poll(() => linesOnScreen(page)).toContain(300);
  await expect.poll(() => outlined(page, LINE_300)).toBe(false);
});

test("Enter jumps to the first result when none is picked with the arrows", async ({ page }) => {
  await openSearch(page);
  await field(page).fill("line 300. the");
  await expect(results(page)).toHaveCount(1);

  await page.keyboard.press("Enter");

  await expect.poll(() => linesOnScreen(page)).toContain(300);
  await expect.poll(() => outlined(page, LINE_300)).toBe(true);
  await expectNoSeriousAxeIssues(page);
});

test("Escape empties the field, then closes search", async ({ page }) => {
  await openSearch(page);
  await field(page).fill("fox");

  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveValue("");
  await page.keyboard.press("Escape");

  await expect(searchDialog(page)).toBeHidden();
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
});

test("works offline", async ({ page, context }) => {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);

  await jumpToLine300(page);

  await expect.poll(() => outlined(page, LINE_300)).toBe(true);
});
