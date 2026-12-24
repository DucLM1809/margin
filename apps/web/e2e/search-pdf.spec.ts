import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { isDesktop } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import { token } from "./highlighting";
import { importAndOpen } from "./library";
import { distance, fromHex, pixelsIn, type ViewportBox } from "./pixels";
import { choose } from "./reading-controls";
import { footer, turnPage } from "./reader-page";

const PDFS = path.resolve(import.meta.dirname, "../../../fixtures/pdf");
/** 15 Pages; "Letter 2" is the heading of Page 5, and nowhere else. */
const TEXT_PDF = path.join(PDFS, "text-with-outline.pdf");
/** 4 Pages, 2 of them only a picture. */
const PARTLY_SCANNED_PDF = path.join(PDFS, "partly-scanned.pdf");

const field = (page: Page) => page.getByRole("combobox", { name: /^Search in / });
const results = (page: Page) => page.getByRole("option");
const searchDialog = (page: Page) => page.getByRole("dialog", { name: "Search in book" });
/** The boxes marking the Search match on a Page, one for each line it is on. */
const markOn = (page: Page, number: number) =>
  page.getByTestId("page-frame").locator(`[data-page="${number}"] [data-search-match] rect`);
const anyMark = (page: Page) => page.locator("[data-search-match]");

async function search(page: Page, query: string) {
  await page.getByRole("button", { name: "Search in book" }).click();
  await expect(field(page)).toBeFocused();
  await field(page).fill(query);
}

/** Jump to the one place a query is found. */
async function jumpTo(page: Page, query: string) {
  await search(page, query);
  await expect(results(page)).toHaveCount(1);
  await results(page).click();
  await expect(searchDialog(page)).toBeHidden();
}

/** Where a Page's heading, alone on its line, is printed around its mark: its first and last dark column. */
async function printedAround(page: Page, mark: ViewportBox) {
  const box = {
    x: Math.round(mark.x) - 30,
    y: Math.round(mark.y),
    width: Math.round(mark.width) + 60,
    height: Math.round(mark.height),
  };
  const dark = (await pixelsIn(page, box)).flatMap(({ r }, index) =>
    r < 120 ? [index % box.width] : [],
  );
  return { left: box.x + Math.min(...dark), right: box.x + Math.max(...dark) + 1 };
}

/** Wait until the mark on Page 5 lies on its heading, wherever that is now. */
async function expectOnHeading(page: Page) {
  await expect(async () => {
    const mark = await markOn(page, 5).boundingBox();
    if (!mark) throw new Error("No mark");
    const printed = await printedAround(page, mark);
    expect(Math.abs(mark.x - printed.left)).toBeLessThan(4);
    expect(Math.abs(mark.x + mark.width - printed.right)).toBeLessThan(4);
  }).toPass();
}

test("jumping to a result marks it on its words, until the next Page turn", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);
  await search(page, "LETTER 2");
  const result = results(page);
  await expect(result).toHaveCount(1);
  await expect(result).toContainText("Letter 2 · Page 5");
  await expect(result.locator("mark")).toHaveText("Letter 2");
  await expectNoSeriousAxeIssues(page);

  await page.keyboard.press("Enter");

  await expect(footer(page)).toContainText("Page 5 of 15");
  await expect(markOn(page, 5)).toHaveCount(1);
  await expectOnHeading(page);
  await expectNoSeriousAxeIssues(page);

  await turnPage(page);
  await expect(anyMark(page)).toHaveCount(0);
  await page.keyboard.press("ArrowLeft");
  await expect(footer(page)).toContainText("Page 5 of 15");
  await expect(anyMark(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back to results" })).toBeHidden();
});

test("the mark stays on its words when the window changes", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);
  await jumpTo(page, "letter 2");
  await expectOnHeading(page);
  const before = await markOn(page, 5).boundingBox();

  const size = page.viewportSize();
  if (!size) throw new Error("No viewport");
  await page.setViewportSize({ width: isDesktop(page) ? 600 : 320, height: size.height - 200 });

  await expect
    .poll(async () => (await markOn(page, 5).boundingBox())?.width)
    .not.toBe(before?.width);
  await expectOnHeading(page);
});

test("the mark stays on its words while zoomed", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);
  await jumpTo(page, "letter 2");
  await expectOnHeading(page);
  const before = await markOn(page, 5).boundingBox();
  if (!before) throw new Error("Not marked");

  await page.keyboard.press("+");
  await page.keyboard.press("+");
  // The heading is at the top left of its Page, out of sight now. Held down, a key stops at the edge.
  for (const key of ["ArrowUp", "ArrowLeft"]) {
    for (let repeat = 0; repeat < 15; repeat++) await page.keyboard.down(key);
    await page.keyboard.up(key);
  }

  await expect
    .poll(async () => (await markOn(page, 5).boundingBox())?.width)
    .toBeCloseTo(before.width * 1.5625, 0);
  await expectOnHeading(page);
});

test("a match over two lines is marked on both, on the right of a Spread too", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);

  // Page 6 is on the right of the Spread that Page 5 starts.
  await jumpTo(page, "glory, or rather, to word my phrase more characteristically");

  await expect(footer(page)).toContainText(`Page ${isDesktop(page) ? 5 : 6} of 15`);
  await expect(markOn(page, 6)).toHaveCount(2);
  const [first, second] = await Promise.all([
    markOn(page, 6).first().boundingBox(),
    markOn(page, 6).last().boundingBox(),
  ]);
  if (!first || !second) throw new Error("Not marked");
  expect(second.y).toBeGreaterThan(first.y);
  // It ends one line and starts the next.
  expect(second.x).toBeLessThan(first.x);
});

test("a match is marked at Night, and unmarked on going back to the results", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);
  await page.getByRole("button", { name: "Text and theme" }).click();
  await choose(page, { setting: "Theme", option: "Night" });
  await page.keyboard.press("Escape");
  await jumpTo(page, "letter 2");
  await expect(markOn(page, 5)).toHaveCount(1);

  const mark = await markOn(page, 5).boundingBox();
  if (!mark) throw new Error("Not marked");
  const pixels = await pixelsIn(page, mark);
  for (const name of ["--reader-selection", "--reader-selection-line"]) {
    const colour = fromHex(await token(page, name));
    expect(
      pixels.some((pixel) => distance(pixel, colour) < 40),
      name,
    ).toBe(true);
  }
  // The letters, inverted, stay light.
  expect(pixels.some(({ r, g, b }) => Math.min(r, g, b) > 200)).toBe(true);

  await page.getByRole("button", { name: "Back to results" }).click();
  await expect(field(page)).toHaveValue("letter 2");
  await page.getByRole("button", { name: "Back to book" }).click();
  await expect(footer(page)).toContainText("Page 5 of 15");
  await expect(anyMark(page)).toHaveCount(0);
});

test("Pages without text have no matches", async ({ page }) => {
  await importAndOpen(page, PARTLY_SCANNED_PDF);

  await search(page, "page has text");
  await expect(results(page)).toHaveCount(2);
  await field(page).fill("zebra crossing");

  await expect(searchDialog(page)).toContainText("Check the spelling, or try a single word.");
  await expect(results(page)).toHaveCount(0);
});
