import { expect, test, type Page } from "@playwright/test";
import { isDesktop } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import { favoriteToggle, mainAction } from "./book-detail-page";
import {
  highlight,
  highlightBar,
  importAndOpen,
  importAndOpenDetail,
  noteField,
  tap,
} from "./highlighting";

// The phone artboards Notes, StateNotesEmpty, BookDetail and BookFinished, below 768 px.

const TITLE = "Numbered Lines";

const tabBar = (page: Page) => page.getByRole("navigation", { name: "Main" });
const band = (page: Page, name: string | RegExp) => page.getByRole("region", { name });
const exportButton = (page: Page, name: string) => page.getByRole("button", { name });

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/** The forest band runs edge to edge from the top of the window. */
async function expectBandAtTop(page: Page, name: string | RegExp) {
  const box = await band(page, name).boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(box).toMatchObject({ x: 0, y: 0, width });
}

/** Book detail and Finished sit in Library's section of the tab bar. */
async function expectLibraryMarked(page: Page) {
  await expect(tabBar(page).getByRole("link", { name: "Library" })).toHaveAttribute(
    "aria-current",
    "true",
  );
}

/** Highlight two passages in the reader, one with a Note. */
async function markTwoPassages(page: Page) {
  await highlight(page, { line: 2, words: "quick brown", colour: "Green" });
  await tap(page, { line: 2, words: "quick brown" });
  await highlightBar(page).getByRole("button", { name: "Note" }).click();
  await noteField(page, "quick brown").fill("Every letter, once.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(noteField(page, "quick brown")).toBeHidden();
  await highlight(page, { line: 4, words: "lazy dog", colour: "Pink" });
}

test.beforeEach(({ page }) => {
  test.skip(isDesktop(page), "The phone artboards");
});

test("Notes: the short title and Export, chips in one row, each card naming its Book", async ({
  page,
}) => {
  await importAndOpen(page);
  await markTwoPassages(page);

  await page.goto("/notes");

  await expect(page.getByRole("heading", { level: 1, name: "Notes", exact: true })).toBeVisible();
  await expect(page.getByText("2 highlights across 1 book")).toBeVisible();
  // Shows "Export", named in full.
  await expect(exportButton(page, "Export as Markdown")).toHaveText("Export");
  await expect(tabBar(page).getByRole("link", { name: "Notes" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const chips = page.getByRole("group", { name: "Filter by book" }).getByRole("button");
  const tops = await chips.evaluateAll((buttons) =>
    buttons.map((button) => button.getBoundingClientRect().top),
  );
  expect(new Set(tops).size).toBe(1);
  const cards = page.getByRole("article");
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText("Chapter 1, page 1");
  await expect(cards.first()).toContainText("Every letter, once.");
  await expect(cards.first()).toContainText(TITLE);
  await expect(cards.first().getByRole("link", { name: "Open in book" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectNoSeriousAxeIssues(page);

  await cards.first().getByRole("link", { name: "Open in book" }).click();
  await expect(page).toHaveURL(/\/read\/[\w-]+/);
});

test("Notes with no Highlights: Export waits for one, and Open a book goes to the library", async ({
  page,
}) => {
  await page.goto("/notes");

  await expect(page.getByText("No highlights yet")).toBeVisible();
  await expect(exportButton(page, "Export as Markdown")).toBeDisabled();
  await expect(exportButton(page, "Export as Markdown")).toHaveAccessibleDescription(
    "Export opens once you have a highlight",
  );
  await expect(
    page.getByRole("heading", { level: 2, name: "Your marked passages collect here" }),
  ).toBeVisible();
  const openBook = page.getByRole("link", { name: "Open a book" });
  const main = await page.getByRole("main").boundingBox();
  const button = await openBook.boundingBox();
  // Across the screen, inside the 20 px gutters.
  expect(button?.width).toBeCloseTo((main?.width ?? 0) - 40, 0);
  await expectNoSidewaysScroll(page);
  await expectNoSeriousAxeIssues(page);

  await openBook.click();
  await expect(page).toHaveURL(/\/library$/);
});

test("Book detail: the band from the top, counts, Highlights, and the pill heart", async ({
  page,
}) => {
  await importAndOpen(page);
  await markTwoPassages(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/book\/[\w-]+$/);

  await expectBandAtTop(page, TITLE);
  await expect(band(page, TITLE).getByRole("link", { name: "Back to library" })).toBeVisible();
  await expect(band(page, TITLE)).toContainText("Chapter 1, page 1 of 24");
  await expect(band(page, TITLE).locator(mainAction(page))).toBeVisible();
  await expect(page.getByRole("list", { name: "About this book" })).toContainText("2 highlights");
  const yourHighlights = page.getByRole("region", { name: "Your highlights" });
  // Latest first.
  await expect(yourHighlights.getByRole("blockquote")).toHaveText(["lazy dog", "quick brown"]);
  await expect(yourHighlights).toContainText("Every letter, once.");
  await expectLibraryMarked(page);
  await expectNoSidewaysScroll(page);
  await expectNoSeriousAxeIssues(page);

  await favoriteToggle(page, { title: TITLE, favorite: false }).click();
  await expect(favoriteToggle(page, { title: TITLE, favorite: true })).toBeVisible();

  await band(page, TITLE).getByRole("link", { name: "Back to library" }).click();
  await expect(page).toHaveURL(/\/library$/);
});

test("Book detail: Remove asks under Mark as finished, Keep it cancels, Remove removes", async ({
  page,
}) => {
  await importAndOpenDetail(page);
  const remove = page.getByRole("button", { name: "Remove from library" });
  const confirm = page.getByRole("group", { name: /^Remove Numbered Lines/ });

  await remove.click();

  await expect(confirm.getByRole("button", { name: "Keep it" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Mark as finished" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectNoSeriousAxeIssues(page);

  await confirm.getByRole("button", { name: "Keep it" }).click();
  await expect(remove).toBeFocused();

  await remove.click();
  await confirm.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByText(`${TITLE} removed from your library`)).toBeVisible();
});

test("Finished: the band holds the counts and the Featured note; Export notes, See in Notes", async ({
  page,
}) => {
  await importAndOpen(page);
  await markTwoPassages(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/book\/[\w-]+$/);

  await page.getByRole("button", { name: "Mark as finished" }).click();

  await expect(page).toHaveURL(/\/finished$/);
  const title = `The end. You finished ${TITLE}`;
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeFocused();
  await expectBandAtTop(page, title);
  await expect(band(page, title).getByRole("list", { name: "What you kept" })).toHaveText(
    "2 highlights, 1 note",
  );
  const featured = band(page, title).getByRole("region", { name: "Your featured note" });
  await expect(featured.getByRole("blockquote")).toHaveText("quick brown");
  await expect(featured).toContainText("Every letter, once.");
  await expect(exportButton(page, "Export notes as Markdown")).toHaveText("Export notes");
  await expect(page.getByRole("link", { name: "See in Notes" })).toBeVisible();
  await expectLibraryMarked(page);
  await expectNoSidewaysScroll(page);
  await expectNoSeriousAxeIssues(page);

  await band(page, title).getByRole("link", { name: "Back to library" }).click();
  await expect(page).toHaveURL(/\/library$/);
});
