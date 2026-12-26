import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { expectNoSeriousAxeIssues } from "./axe";
import { bookmarkList, bookmarkToggle, contents, openBookmarks } from "./contents";
import { phoneAndDesktop } from "./devices";
import { highlightBar, noteField, noteMarker, selectionBar, swatch, token } from "./highlighting";
import { bookCards, importAndOpen, importBooks, NO_COVER, openBook } from "./library";
import { distance, fromHex, pixelsIn } from "./pixels";
import { settled } from "./reader-layout";
import { footer, turnPage } from "./reader-page";

// The PDF Books gate: a phone and a desktop on one Account share a PDF Book's
// Reading position, Bookmarks, Highlights and Notes, its file staying on each.

/** 15 Pages; "Letter 2" is the heading of Page 5, which opens a Spread. */
const TEXT_PDF = path.resolve(import.meta.dirname, "../../../fixtures/pdf/text-with-outline.pdf");
const TITLE = "Frankenstein: Letters and Two Chapters";
const PASSAGE = "Letter 2";

const highlightOn = (page: Page, number: number) =>
  page.getByTestId("page-frame").locator(`[data-page="${number}"] [data-highlight] rect`);

async function turnToLetter2(page: Page) {
  while (!(await footer(page).textContent())?.includes("Page 5 of 15")) await turnPage(page);
}

/** Select Page 5's heading, its first two words, from the keyboard, and highlight it Green. */
async function highlightLetter2(page: Page) {
  await page.keyboard.press("Shift+ArrowRight");
  await expect(selectionBar(page)).toBeVisible();
  await page.keyboard.press("Shift+ArrowRight");
  await swatch(selectionBar(page), "Green").click();
  await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
}

/** Page 5's heading is highlighted, in Green. */
async function expectGreenOnLetter2(page: Page) {
  await expect(highlightOn(page, 5)).toHaveCount(1, { timeout: 15_000 });
  const green = fromHex(await token(page, "--reader-hl-green"));
  await expect
    .poll(async () => {
      const box = await highlightOn(page, 5).boundingBox();
      return box !== null && (await pixelsIn(page, box)).some((at) => distance(at, green) < 8);
    })
    .toBe(true);
}

/** The Book's only Bookmark is on Page 5. */
async function expectBookmarkOnLetter2(page: Page) {
  await expect(bookmarkToggle(page)).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
  await openBookmarks(page);
  const mark = bookmarkList(page).getByRole("listitem");
  await expect(mark).toHaveCount(1);
  await expect(mark).toContainText("Page 5");
  await settled(contents(page));
}

test(
  "a PDF Book open on a phone and a desktop: a Reading position, Highlight and Bookmark made on the desktop reach the phone",
  { tag: "@desktop" },
  async ({ browser, baseURL }) => {
    // Both Devices are made here; the phone project has nothing more to add.
    if (!baseURL) throw new Error("No baseURL");
    const { phone, desktop } = await phoneAndDesktop({ browser, baseURL });
    await importAndOpen(desktop, TEXT_PDF);
    await importAndOpen(phone, TEXT_PDF);
    await expect(footer(phone)).toContainText("Page 1 of 15");

    await turnToLetter2(desktop);
    await expect(footer(phone)).toContainText("Page 5 of 15", { timeout: 15_000 });

    await highlightLetter2(desktop);
    await desktop.keyboard.press("Escape");
    await bookmarkToggle(desktop).click();
    await expect(bookmarkToggle(desktop)).toHaveAttribute("aria-pressed", "true");
    await expectGreenOnLetter2(phone);
    await expectBookmarkOnLetter2(phone);
    await expectNoSeriousAxeIssues(phone);

    await phone.context().close();
    await desktop.context().close();
  },
);

test(
  "a PDF Book only on the desktop waits on the phone with its Generated cover, and importing its file there brings back its marks and Reading position",
  { tag: "@desktop" },
  async ({ browser, baseURL }) => {
    if (!baseURL) throw new Error("No baseURL");
    const { phone, desktop } = await phoneAndDesktop({ browser, baseURL });
    await importBooks(phone, NO_COVER);
    await importAndOpen(desktop, TEXT_PDF);
    await turnToLetter2(desktop);
    await bookmarkToggle(desktop).click();
    await expect(bookmarkToggle(desktop)).toHaveAttribute("aria-pressed", "true");
    await highlightLetter2(desktop);
    await highlightBar(desktop).getByRole("button", { name: "Note" }).click();
    await noteField(desktop, PASSAGE).fill("The voyage begins.");
    await desktop.getByRole("button", { name: "Save" }).click();
    await expect(desktop.getByText("Note saved to Notes")).toBeVisible();

    const band = phone.getByRole("region", { name: "On your other devices" });
    await expect(band.getByRole("listitem")).toHaveCount(1, { timeout: 15_000 });
    await expect(band.getByRole("heading", { name: TITLE })).toBeVisible();
    // The desktop's cover is the first Page; here its title and author are lettered instead.
    const cover = band.getByTestId("book-cover");
    await expect(cover).toContainText(TITLE);
    await expect(cover).toContainText("Mary Shelley");
    await expect(cover.locator("img")).toHaveCount(0);
    await expectNoSeriousAxeIssues(phone);

    const chooser = phone.waitForEvent("filechooser");
    await band.getByRole("button", { name: "Import to read" }).click();
    await (await chooser).setFiles(TEXT_PDF);
    await phone.getByRole("link", { name: "Go to library" }).click();
    await expect(band).toHaveCount(0);
    const card = bookCards(phone).filter({ hasText: TITLE });
    await expect(card).toHaveCount(1);
    await expect(card.getByTestId("book-cover").locator("img")).toBeVisible();

    await openBook(phone, TITLE);
    await expect(footer(phone)).toContainText("Page 5 of 15");
    await expectGreenOnLetter2(phone);
    await expect(noteMarker(phone, PASSAGE)).toBeVisible();
    await expectBookmarkOnLetter2(phone);
    await phone.goto("/notes");
    const item = phone.getByRole("article");
    await expect(item).toHaveCount(1);
    await expect(item).toContainText(PASSAGE);
    await expect(item).toContainText("The voyage begins.");
    await expectNoSeriousAxeIssues(phone);

    await phone.context().close();
    await desktop.context().close();
  },
);
