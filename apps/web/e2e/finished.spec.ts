import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expectNoSeriousAxeIssues } from "./axe";
import { mainAction } from "./book-detail-page";
import { highlight, highlightBar, NUMBERED, tap } from "./highlighting";
import { chooseFilesButton } from "./app-layout";

const NO_COVER = path.resolve(
  import.meta.dirname,
  "../../../fixtures/epub/synthetic/no-cover.epub",
);
const TITLE = "Numbered Lines";

const books = (page: Page) => page.getByRole("list", { name: "Books" }).getByRole("listitem");
const bookCard = (page: Page, title: string) => books(page).filter({ hasText: title });
const footer = (page: Page) => page.getByRole("contentinfo");
const counts = (page: Page) => page.getByRole("list", { name: "What you kept" });
const featuredNote = (page: Page) => page.getByRole("region", { name: "Your featured note" });
const latestHighlight = (page: Page) => page.getByRole("region", { name: "Your latest highlight" });
const somethingNew = (page: Page) => page.getByRole("region", { name: "Start something new" });
const exportButton = (page: Page) => page.getByRole("button", { name: "Export notes as Markdown" });
const markFinished = (page: Page) => page.getByRole("button", { name: "Mark as finished" });
const noteField = (page: Page, passage: string) =>
  page.getByRole("textbox", { name: `Note on “${passage}”` });

/** Import EPUB files into an empty library and go back to it. */
async function importBooks(page: Page, files: string[]) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();
  await (await chooser).setFiles(files);
  await page.getByRole("link", { name: "Go to library" }).click();
  await expect(books(page)).toHaveCount(files.length);
}

/** From the library, a Book's detail page, through its grid card. */
async function openDetail(page: Page, title: string) {
  await bookCard(page, title).getByRole("link").click();
  await expect(page).toHaveURL(/\/book\/[\w-]+$/);
}

/** From the library, the reader on a Book. */
async function openBook(page: Page, title: string) {
  await openDetail(page, title);
  await mainAction(page).click();
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(footer(page)).toContainText("Page ");
}

async function toLibrary(page: Page) {
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page).toHaveURL("/library");
}

/** Highlight some words in Green, then write a Note on them and save it. */
async function writeNote(
  page: Page,
  { line, words, note }: { line: number; words: string; note: string },
) {
  await highlight(page, { line, words, colour: "Green" });
  await tap(page, { line, words });
  await highlightBar(page).getByRole("button", { name: "Note" }).click();
  await noteField(page, words).fill(note);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(noteField(page, words)).toBeHidden();
}

/** Mark the Book on its detail page Finished, landing on the Finished screen. */
async function finishFromDetail(page: Page, title: string) {
  await markFinished(page).click();
  await expect(page).toHaveURL(/\/book\/[\w-]+\/finished$/);
  await expect(
    page.getByRole("heading", { level: 1, name: `The end. You finished ${title}` }),
  ).toBeFocused();
}

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test("Mark as finished on Book detail shows the counts and the Featured note with its passage", async ({
  page,
}) => {
  await importBooks(page, [NUMBERED]);
  await openBook(page, TITLE);
  await writeNote(page, { line: 2, words: "quick brown", note: "A short one." });
  await writeNote(page, { line: 4, words: "lazy dog", note: "The longest note on this Book." });
  await highlight(page, { line: 3, words: "brown fox", colour: "Pink" });
  await toLibrary(page);
  await openDetail(page, TITLE);

  await finishFromDetail(page, TITLE);

  await expect(counts(page)).toContainText("3 highlights");
  await expect(counts(page)).toContainText("2 notes");
  await expect(featuredNote(page)).toContainText("The longest note on this Book.");
  await expect(featuredNote(page).getByRole("blockquote")).toHaveText("lazy dog");
  await expect(latestHighlight(page)).toHaveCount(0);
  // The only Book is Finished: nothing New to suggest.
  await expect(somethingNew(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Add ${TITLE} to favorites` })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectNoSeriousAxeIssues(page);

  await page.getByRole("button", { name: `Add ${TITLE} to favorites` }).click();
  await expect(page.getByRole("button", { name: `Remove ${TITLE} from favorites` })).toBeVisible();

  await page.getByRole("link", { name: "See in Notes" }).click();

  await expect(page).toHaveURL(/\/notes\?book=[\w-]+$/);
  await expect(page.getByRole("button", { name: /^Numbered Lines 3/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("Export notes as Markdown saves this Book's Highlights", async ({ page }) => {
  await importBooks(page, [NUMBERED]);
  await openBook(page, TITLE);
  await highlight(page, { line: 2, words: "quick brown", colour: "Yellow" });
  await toLibrary(page);
  await openDetail(page, TITLE);
  await finishFromDetail(page, TITLE);

  const downloading = page.waitForEvent("download");
  await exportButton(page).click();
  const download = await downloading;

  expect(download.suggestedFilename()).toMatch(/^Numbered Lines-notes-\d{4}-\d{2}-\d{2}\.md$/);
  const text = await readFile(await download.path(), "utf8");
  expect(text).toContain(`# ${TITLE}\n`);
  expect(text).toContain("> quick brown\n");
  await expect(page.getByText("Saved 1 highlight as a Markdown file")).toBeVisible();
});

test("without Notes, the most recent Highlight is featured", async ({ page }) => {
  await importBooks(page, [NUMBERED]);
  await openBook(page, TITLE);
  await highlight(page, { line: 5, words: "lazy dog", colour: "Pink" });
  await highlight(page, { line: 2, words: "quick brown", colour: "Green" });
  await toLibrary(page);
  await openDetail(page, TITLE);

  await finishFromDetail(page, TITLE);

  await expect(counts(page)).toContainText("0 notes");
  await expect(featuredNote(page)).toHaveCount(0);
  await expect(latestHighlight(page).getByRole("blockquote")).toHaveText("quick brown");
});

test("Mark as finished on the last Screen lands here, with New Books to start next", async ({
  page,
}) => {
  await importBooks(page, [NO_COVER, NUMBERED]);
  await openBook(page, "A Book Without a Cover");
  const turns = markFinished(page);
  for (let turn = 0; turn < 40 && !(await turns.isVisible()); turn++) {
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(150);
  }

  await markFinished(page).click();

  await expect(page).toHaveURL(/\/book\/[\w-]+\/finished$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "The end. You finished A Book Without a Cover" }),
  ).toBeVisible();
  // No Highlights: no Featured note, and nothing to export or see in Notes.
  await expect(counts(page)).toContainText("0 highlights");
  await expect(featuredNote(page)).toHaveCount(0);
  await expect(latestHighlight(page)).toHaveCount(0);
  await expect(exportButton(page)).toBeDisabled();
  await expect(page.getByRole("link", { name: "See in Notes" })).toHaveCount(0);
  await expect(somethingNew(page).getByRole("listitem")).toHaveCount(1);
  await expectNoSidewaysScroll(page);
  await expectNoSeriousAxeIssues(page);

  // Going back finds the last Screen showing Finished.
  await page.goBack();
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(page.getByText("Finished", { exact: true })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/book\/[\w-]+$/);
  await expect(mainAction(page)).toHaveText("Read again");
});

test("Start something new opens a New Book's page", async ({ page }) => {
  await importBooks(page, [NUMBERED, NO_COVER]);
  await openDetail(page, TITLE);
  await finishFromDetail(page, TITLE);

  await somethingNew(page)
    .getByRole("link", { name: /A Book Without a Cover/ })
    .click();

  await expect(page).toHaveURL(/\/book\/[\w-]+$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "A Book Without a Cover" }),
  ).toBeVisible();
});

test("a reload or later visit goes to Book detail; a Removed Book's goes to the library", async ({
  page,
}) => {
  await importBooks(page, [NUMBERED]);
  await openDetail(page, TITLE);
  const bookUrl = page.url();
  await finishFromDetail(page, TITLE);
  const finishedUrl = page.url();

  await page.reload();

  await expect(page).toHaveURL(bookUrl);
  await expect(mainAction(page)).toHaveText("Read again");

  await page.goto(finishedUrl);
  await expect(page).toHaveURL(bookUrl);

  await page.getByRole("button", { name: "Remove from library" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page).toHaveURL("/library");

  await page.goto(finishedUrl);
  await expect(page).toHaveURL("/library");
});

test("works offline", async ({ page, context }) => {
  await importBooks(page, [NUMBERED]);
  await openDetail(page, TITLE);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();

  await finishFromDetail(page, TITLE);

  await expect(counts(page)).toContainText("0 highlights");
});
