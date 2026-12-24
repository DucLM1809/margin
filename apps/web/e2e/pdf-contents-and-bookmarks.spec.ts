import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { isDesktop } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import {
  bookmarkList,
  bookmarkToggle,
  chapters,
  contents,
  openBookmarks,
  openContents,
} from "./contents";
import { importAndOpen } from "./library";
import { footer, turnPage } from "./reader-page";
import { settled } from "./reader-layout";

const PDFS = path.resolve(import.meta.dirname, "../../../fixtures/pdf");
/** 15 Pages with an outline of 6 entries. */
const TEXT_PDF = path.join(PDFS, "text-with-outline.pdf");
const NO_OUTLINE_PDF = path.join(PDFS, "text-without-outline.pdf");
/** 4 Pages without an outline; Pages 3 and 4 are only a picture. */
const PARTLY_SCANNED_PDF = path.join(PDFS, "partly-scanned.pdf");

const pageSheet = (page: Page, number: number) =>
  page.getByTestId("page-frame").locator(`[data-page="${number}"]`);
const expectPressed = (page: Page, pressed: boolean) =>
  expect(bookmarkToggle(page)).toHaveAttribute("aria-pressed", String(pressed));

test("Contents lists the outline, and an entry jumps to its Page", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);
  await openContents(page);
  await expect(chapters(page)).toHaveText([
    /^Title page.*1$/,
    /^Letters.*2$/,
    /^Letter 1.*2$/,
    /^Letter 2.*5$/,
    /^Chapter 1.*8$/,
    /^Chapter 2.*12$/,
  ]);
  await expect(chapters(page).nth(0)).toContainText("Reading");
  await settled(contents(page));
  await expectNoSeriousAxeIssues(page);

  await chapters(page).nth(3).getByRole("button").click();

  await expect(contents(page)).toBeHidden();
  await expect(footer(page)).toContainText("Page 5 of 15");
  await openContents(page);
  await expect(chapters(page).nth(3)).toContainText("Reading");

  // Page 8 is on the right of its Spread.
  await chapters(page).nth(4).getByRole("button").click();

  await expect(contents(page)).toBeHidden();
  await expect(pageSheet(page, 8)).toBeVisible();
  await expect(footer(page)).toContainText(`Page ${isDesktop(page) ? 7 : 8} of 15`);
});

test("without an outline, Contents says so", async ({ page }) => {
  await importAndOpen(page, NO_OUTLINE_PDF);

  await openContents(page);

  await expect(contents(page).getByText("No contents", { exact: true })).toBeVisible();
  await expect(chapters(page)).toHaveCount(0);
});

test("a Bookmark shows its Page and a snippet, and jumps back after a reload", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);
  while (!(await pageSheet(page, 5).isVisible())) await turnPage(page);
  await expectPressed(page, false);

  await bookmarkToggle(page).click();

  await expectPressed(page, true);
  await turnPage(page);
  await expectPressed(page, false);
  await page.reload();
  await openBookmarks(page);
  const mark = bookmarkList(page).getByRole("listitem");
  await expect(mark).toHaveCount(1);
  await expect(mark).toContainText(isDesktop(page) ? /^Page 5/ : /^Letter 2 · Page 5/);
  await expect(mark).toContainText(/Letter 2 .*…$/);
  await settled(contents(page));
  await expectNoSeriousAxeIssues(page);

  await mark.getByRole("button").click();

  await expect(contents(page)).toBeHidden();
  await expect(footer(page)).toContainText("Page 5 of 15");
  await expectPressed(page, true);

  await bookmarkToggle(page).click();

  await expectPressed(page, false);
  await openBookmarks(page);
  await expect(bookmarkList(page)).toContainText("No bookmarks yet");
});

test("a Page without text is bookmarked by its Page alone", async ({ page }) => {
  await importAndOpen(page, PARTLY_SCANNED_PDF);
  while (!(await pageSheet(page, 3).isVisible())) await turnPage(page);

  await bookmarkToggle(page).click();

  await expectPressed(page, true);
  await openBookmarks(page);
  await expect(bookmarkList(page).getByRole("listitem")).toHaveText("Page 3");
});

test("a zoomed Page is bookmarked whole, once, and shows in the Spread holding it", async ({
  page,
}) => {
  await importAndOpen(page, TEXT_PDF);
  const size = page.viewportSize();
  if (!size) throw new Error("No viewport");
  // One Page a Screen on both artboards, so the Bookmark is on an even Page.
  await page.setViewportSize({ width: 600, height: size.height });
  await expect(pageSheet(page, 2)).toBeHidden();
  await turnPage(page);
  const canvas = pageSheet(page, 2).locator("canvas");
  const width = async () => (await canvas.boundingBox())?.width ?? 0;
  const whole = await width();
  await page.keyboard.press("+");
  await expect.poll(width).toBeGreaterThan(whole * 1.2);

  await bookmarkToggle(page).click();
  await expectPressed(page, true);
  await page.keyboard.press("0");
  await expect.poll(width).toBeCloseTo(whole, 0);
  await expectPressed(page, true);

  await page.setViewportSize(size);
  await expect(pageSheet(page, 1)).toBeVisible({ visible: isDesktop(page) });
  await expectPressed(page, true);
  await openBookmarks(page);
  await expect(bookmarkList(page).getByRole("listitem")).toHaveCount(1);
  await expect(bookmarkList(page).getByRole("listitem")).toContainText("Page 2");
});
