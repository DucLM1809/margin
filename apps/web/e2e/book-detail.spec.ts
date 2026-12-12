import { expect, test, type Page } from "@playwright/test";
import { isDesktop, notesLink } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import { favoriteToggle, mainAction } from "./book-detail-page";
import { highlight } from "./highlighting";
import { importAndOpen } from "./library";

const TITLE = "Numbered Lines";

const footer = (page: Page) => page.getByRole("contentinfo");
const books = (page: Page) => page.getByRole("list", { name: "Books" }).getByRole("listitem");
const band = (page: Page) => page.getByRole("region", { name: TITLE });
const counts = (page: Page) => page.getByRole("list", { name: "About this book" });
const yourHighlights = (page: Page) => page.getByRole("region", { name: "Your highlights" });
const contents = (page: Page) =>
  page.getByRole("region", { name: "Contents" }).getByRole("listitem");
const removeButton = (page: Page) => page.getByRole("button", { name: "Remove from library" });
const confirm = (page: Page) => page.getByRole("group", { name: /^Remove Numbered Lines/ });

/** From the reader, back to the library. */
async function toLibrary(page: Page) {
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page).toHaveURL("/library");
}

/** From the library, the Book's page, through its grid card. */
async function openDetail(page: Page) {
  await books(page).first().getByRole("link").click();
  await expect(page).toHaveURL(/\/book\/[\w-]+$/);
  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
}

/** Turn Screens until the footer's Page moves, so the Book becomes Reading. */
async function turnAPage(page: Page) {
  await expect(footer(page)).toContainText("Page ");
  const before = (await footer(page).textContent()) ?? "";
  await expect(async () => {
    await page.keyboard.press("ArrowRight");
    await expect(footer(page)).not.toHaveText(before, { timeout: 1_000 });
  }).toPass();
}

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ page }) => {
  await importAndOpen(page);
  await toLibrary(page);
});

test("a grid card opens the Book's page with its facts, counts and contents", async ({ page }) => {
  await openDetail(page);

  await expect(band(page)).toContainText("Margin Fixtures");
  // Opened once, so its place is saved: still New until a Page turn.
  await expect(band(page)).toContainText("Chapter 1, page 1 of 24");
  await expect(band(page).getByRole("progressbar")).toBeVisible();
  await expect(
    band(page).locator(favoriteToggle(page, { title: TITLE, favorite: false })),
  ).toBeVisible();
  await expect(mainAction(page)).toHaveText("Start reading");
  await expect(counts(page)).toContainText("3 chapters");
  await expect(counts(page)).toContainText("24 pages");
  await expect(counts(page)).toContainText("0 highlights");
  await expect(yourHighlights(page)).toContainText("No highlights yet");
  await expect(yourHighlights(page).getByRole("link", { name: "All notes" })).toHaveCount(0);
  if (isDesktop(page)) {
    await expect(contents(page)).toHaveCount(3);
    await expect(contents(page).nth(1)).toContainText(/Chapter 2.*Page 8/);
  } else {
    // A phone leaves the Contents to the reader's Contents sheet.
    await expect(page.getByRole("region", { name: "Contents" })).toHaveCount(0);
  }
  await expectNoSidewaysScroll(page);
  await expectNoSeriousAxeIssues(page);
});

test("the favorite toggle marks the Book a favorite", async ({ page }) => {
  await openDetail(page);

  await band(page)
    .locator(favoriteToggle(page, { title: TITLE, favorite: false }))
    .click();

  await expect(
    band(page).locator(favoriteToggle(page, { title: TITLE, favorite: true })),
  ).toBeVisible();
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Favorites 1/ })).toBeVisible();
});

test("the main button follows Book status, and Read again starts over until a Page turn", async ({
  page,
}) => {
  await openDetail(page);
  await mainAction(page).click();
  await turnAPage(page);
  await toLibrary(page);
  await openDetail(page);
  await expect(mainAction(page)).toHaveText("Continue reading");
  await expect(band(page)).toContainText(/Chapter 1, page \d+ of 24/);

  await page.getByRole("button", { name: "Mark as finished" }).click();

  // The Finished screen shows; going back finds the Book Finished.
  await expect(page).toHaveURL(/\/book\/[\w-]+\/finished$/);
  await page.goBack();
  await expect(mainAction(page)).toHaveText("Read again");
  await expect(page.getByRole("button", { name: "Mark as finished" })).toHaveCount(0);

  await mainAction(page).click();

  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(footer(page)).toContainText("Page 1 of 24");
  await toLibrary(page);
  await expect(page.getByRole("button", { name: /^Finished 1/ })).toBeVisible();
  await openDetail(page);
  await expect(mainAction(page)).toHaveText("Read again");

  await mainAction(page).click();
  await turnAPage(page);
  await toLibrary(page);

  await expect(page.getByRole("button", { name: /^Finished 0/ })).toBeVisible();
  await openDetail(page);
  await expect(mainAction(page)).toHaveText("Continue reading");
});

// A phone's Book detail has no Contents.
test("a Contents entry opens the reader at that chapter", { tag: "@desktop" }, async ({ page }) => {
  await openDetail(page);

  await contents(page).nth(1).getByRole("link").click();

  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(footer(page)).toContainText("Page 8 of 24");
  // Still New: a jump isn't a Page turn.
  await toLibrary(page);
  await expect(page.getByRole("button", { name: /^New 1/ })).toBeVisible();
});

test("the latest Highlights show, with All notes for this Book", async ({ page }) => {
  await openDetail(page);
  await mainAction(page).click();
  await highlight(page, { line: 2, words: "quick brown", colour: "Green" });
  await toLibrary(page);
  await openDetail(page);

  await expect(counts(page)).toContainText("1 highlight");
  await expect(yourHighlights(page).getByRole("blockquote")).toHaveText("quick brown");
  await expectNoSeriousAxeIssues(page);

  await yourHighlights(page).getByRole("link", { name: "All notes" }).click();

  await expect(page).toHaveURL(/\/notes\?book=[\w-]+$/);
  await expect(page.getByRole("button", { name: /^Numbered Lines 1/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("Remove asks first, Keep it cancels, and Remove keeps the Highlights in Notes", async ({
  page,
}) => {
  await openDetail(page);
  await mainAction(page).click();
  await highlight(page, { line: 2, words: "quick brown", colour: "Yellow" });
  await highlight(page, { line: 4, words: "lazy dog", colour: "Pink" });
  await toLibrary(page);
  await openDetail(page);

  await removeButton(page).click();

  await expect(confirm(page)).toContainText(
    `Remove ${TITLE} from this device? Your 2 highlights stay in Notes.`,
  );
  await expect(confirm(page).getByRole("button", { name: "Keep it" })).toBeFocused();
  await expectNoSeriousAxeIssues(page);

  await confirm(page).getByRole("button", { name: "Keep it" }).click();

  await expect(confirm(page)).toHaveCount(0);
  await expect(removeButton(page)).toBeFocused();

  await removeButton(page).click();
  await confirm(page).getByRole("button", { name: "Remove", exact: true }).click();

  await expect(page).toHaveURL("/library");
  const toast = page.getByRole("status").filter({ hasText: "removed from your library" });
  await expect(toast).toContainText(`${TITLE} removed from your library`);
  await expect(page.getByRole("link", { name: new RegExp(TITLE) })).toHaveCount(0);

  await notesLink(page).click();
  await expect(page.getByText("2 highlights across 1 book")).toBeVisible();
});

test("Remove leaves out the Highlights sentence when there are none", async ({ page }) => {
  await openDetail(page);

  await removeButton(page).click();

  await expect(confirm(page)).toContainText(`Remove ${TITLE} from this device?`);
  await expect(confirm(page)).not.toContainText("highlight");
});

test("a Removed or unknown Book's page goes to the library", async ({ page }) => {
  await openDetail(page);
  const bookUrl = page.url();
  await removeButton(page).click();
  await confirm(page).getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page).toHaveURL("/library");

  await page.goto(bookUrl);
  await expect(page).toHaveURL("/library");

  await page.goto("/book/no-such-book");
  await expect(page).toHaveURL("/library");
});

test("Resume and Recent books still open the reader", async ({ page }) => {
  await openDetail(page);
  await mainAction(page).click();
  await turnAPage(page);
  await toLibrary(page);

  await page.getByRole("link", { name: "Resume" }).click();
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);

  const recent = page.getByRole("region", { name: "Recent books" });
  await toLibrary(page);
  // The Recent books row is left out at phone width.
  if (await recent.isVisible()) {
    await recent.getByRole("link").first().click();
    await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  }
});

test("works offline", async ({ page, context }) => {
  await openDetail(page);
  const bookUrl = page.url();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);

  await page.goto(bookUrl);

  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await expect(contents(page)).toHaveCount(isDesktop(page) ? 3 : 0);
});
