import { expect, type Page } from "@playwright/test";
import path from "node:path";
import { chooseFilesButton } from "./app-layout";
import { readFromDetail } from "./book-detail-page";

// Putting Books in the Library and opening them, for tests about something
// else. import.spec.ts tests the Import screens themselves.

export const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
/** A Book of numbered lines, "Line n. The quick brown fox jumps over the lazy dog.", each `p#line-n`. */
export const NUMBERED = path.join(FIXTURES, "synthetic/numbered-lines.epub");
export const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
export const NO_COVER = path.join(FIXTURES, "synthetic/no-cover.epub");

export const PDFS = path.resolve(import.meta.dirname, "../../../fixtures/pdf");
/** "Letter 2" is the heading of Page 5, alone on its line and nowhere else. */
export const TEXT_PDF = path.join(PDFS, "text-with-outline.pdf");
/** 4 Pages without an outline; Pages 3 and 4 are only a picture. */
export const PARTLY_SCANNED_PDF = path.join(PDFS, "partly-scanned.pdf");
/** Without a title either: its Book is named after the file. */
export const NO_OUTLINE_PDF = path.join(PDFS, "text-without-outline.pdf");

/** The Library's Book cards. */
export const bookCards = (page: Page) =>
  page.getByRole("list", { name: "Books" }).getByRole("listitem");

/**
 * Import files into an empty Library through its file picker, wait until the
 * import queue has been through every one (added or not), and go back to the
 * Library.
 */
export async function importBooks(page: Page, files: string | string[]) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();
  await (await chooser).setFiles(files);
  await expect(
    page.getByRole("status").filter({ hasText: /^\d+ of \d+ books? added$/ }),
  ).toBeVisible();
  await expect(page.getByText(/^(Waiting its turn|Reading the file)/)).toHaveCount(0, {
    timeout: 30_000,
  });
  await page.getByRole("link", { name: "Go to library" }).click();
  await expect(page).toHaveURL("/library");
}

/** From the Library, open a Book's detail page through its card (the only card, without a title). */
export async function openDetail(page: Page, title?: string) {
  const cards = bookCards(page);
  await (title ? cards.filter({ hasText: title }) : cards).getByRole("link").click();
  await expect(page).toHaveURL(/\/book\/[\w-]+$/);
}

/** From the Library, open a Book in the reader through its detail page, and wait for its first Screen. */
export async function openBook(page: Page, title?: string) {
  await openDetail(page, title);
  await readFromDetail(page);
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(page.getByRole("contentinfo")).toContainText("Page ");
}

/** Import the numbered-lines Book into an empty Library and open its detail page. */
export async function importAndOpenDetail(page: Page) {
  await importBooks(page, NUMBERED);
  await openDetail(page);
}

/** Import a Book (the numbered-lines one unless given another) and open it in the reader. */
export async function importAndOpen(page: Page, file = NUMBERED) {
  await importBooks(page, file);
  await openBook(page);
}
