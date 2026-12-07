import { expect, test, type Frame, type Page } from "@playwright/test";
import path from "node:path";
import { expectNoSeriousAxeIssues } from "./axe";
import { readFromDetail } from "./book-detail-page";
import { chooseFilesButton } from "./app-layout";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
const NO_COVER = path.join(FIXTURES, "synthetic/no-cover.epub");
const NUMBERED = path.join(FIXTURES, "synthetic/numbered-lines.epub");

async function importBook(page: Page, file: string) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();
  await (await chooser).setFiles(file);
  // Choosing files opens the import queue; go back once the Book is added.
  await page.getByRole("link", { name: "Go to library" }).click();
  await expect(page.getByRole("list", { name: "Books" }).getByRole("listitem")).toHaveCount(1);
}

async function openBook(page: Page, title: string) {
  await bookCard(page, title).getByRole("link").click();
  await readFromDetail(page);
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(footer(page)).toContainText("Page ");
}

async function backToLibrary(page: Page) {
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page).toHaveURL("/library");
}

const footer = (page: Page) => page.getByRole("contentinfo");
const readerArea = (page: Page) => page.getByRole("main");
const continueCard = (page: Page) => page.getByRole("region", { name: "Continue reading" });
const bookCard = (page: Page, title: string) =>
  page.getByRole("list", { name: "Books" }).getByRole("listitem").filter({ hasText: title });

/** The Page number the footer shows. */
async function footerPage(page: Page): Promise<number> {
  return Number(/Page (\d+) of/.exec((await footer(page).textContent()) ?? "")?.[1]);
}

/** The iframe holding the Book's current section. */
async function bookFrame(page: Page): Promise<Frame> {
  const current = () => page.frames().findLast((frame) => frame.url().startsWith("blob:"));
  await expect.poll(() => current() !== undefined).toBe(true);
  const frame = current();
  if (!frame) throw new Error("No book frame");
  return frame;
}

/** Numbers of the numbered-lines lines on screen, in reading order; empty while a section is swapped in. */
async function linesOnScreen(page: Page): Promise<number[]> {
  try {
    const area = await readerArea(page).boundingBox();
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

/** The number of the first numbered-lines line on screen, or 0 while a section is swapped in. */
async function firstLineOnScreen(page: Page): Promise<number> {
  return (await linesOnScreen(page))[0] ?? 0;
}

/** Turn forward until the footer shows a Page past `page`; returns the first line on screen. */
async function turnPastPage(page: Page, pageNumber: number): Promise<number> {
  let line = 0;
  for (let turn = 0; turn < 40 && (await footerPage(page)) <= pageNumber; turn++) {
    const before = await firstLineOnScreen(page);
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => firstLineOnScreen(page)).not.toBe(before);
  }
  await expect.poll(async () => (line = await firstLineOnScreen(page))).toBeGreaterThan(0);
  return line;
}

/** Turn forward until the reader offers Mark as finished. */
async function turnToLastScreen(page: Page) {
  const markFinished = page.getByRole("button", { name: "Mark as finished" });
  for (let turn = 0; turn < 40 && !(await markFinished.isVisible()); turn++) {
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(150);
  }
  await expect(markFinished).toBeVisible();
}

/**
 * Every text the "Laying out pages" opening state shows while the Book after
 * `open` is laid out; it may be on screen for a single frame.
 */
async function openingStateTexts(page: Page, open: () => Promise<void>): Promise<string[]> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { openingTexts: seen });
    new MutationObserver(() => {
      const bar = document.querySelector("[role='progressbar'][aria-labelledby]");
      const label = bar?.getAttribute("aria-labelledby");
      if (!bar || !label || document.getElementById(label)?.textContent !== "Laying out pages") {
        return;
      }
      const text = bar.parentElement?.textContent ?? "";
      if (!seen.includes(text)) seen.push(text);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await open();
  return page.evaluate(() =>
    "openingTexts" in window && Array.isArray(window.openingTexts)
      ? window.openingTexts.map(String)
      : [],
  );
}

test("reopening a Book lands on the Screen it was left at", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const line = await turnPastPage(page, 2);
  const pageNumber = await footerPage(page);
  await backToLibrary(page);

  await continueCard(page).getByRole("link", { name: "Resume" }).click();

  await expect(footer(page)).toContainText(`Page ${pageNumber} of 24`);
  await expect.poll(() => firstLineOnScreen(page)).toBe(line);
});

test("hiding and showing the top bar and footer keeps the Reading position", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const line = await turnPastPage(page, 2);
  const pageNumber = await footerPage(page);

  // The page grows and shrinks, so the Book is laid out again around the same text.
  await page.getByRole("button", { name: "Hide reader controls" }).click();
  await expect(footer(page)).toBeHidden();
  await expect.poll(() => linesOnScreen(page)).toContain(line);
  await page.getByRole("button", { name: "Show reader controls" }).click();

  await expect(footer(page)).toContainText(`Page ${pageNumber} of 24`);
  await expect.poll(() => linesOnScreen(page)).toContain(line);
  await backToLibrary(page);
  await continueCard(page).getByRole("link", { name: "Resume" }).click();
  await expect.poll(() => linesOnScreen(page)).toContain(line);
});

test("the Next screen button moves the Reading position", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  let before = 0;
  await expect.poll(async () => (before = await firstLineOnScreen(page))).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Next screen" }).click();
  let line = 0;
  await expect
    .poll(async () => {
      line = await firstLineOnScreen(page);
      return line > 0 && line !== before;
    })
    .toBe(true);
  await backToLibrary(page);

  await continueCard(page).getByRole("link", { name: "Resume" }).click();
  await expect.poll(() => firstLineOnScreen(page)).toBe(line);
});

test("reopening after a reload lands on the same Screen", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const line = await turnPastPage(page, 1);
  const pageNumber = await footerPage(page);

  await page.reload();

  await expect(footer(page)).toContainText(`Page ${pageNumber} of 24`);
  await expect.poll(() => firstLineOnScreen(page)).toBe(line);
});

test("opening and closing a New Book without turning a Page leaves it New", async ({ page }) => {
  await importBook(page, TIME_MACHINE);
  await openBook(page, "The Time Machine");

  await backToLibrary(page);

  await expect(bookCard(page, "The Time Machine")).toContainText("New");
});

test("a Page turn makes the Book Reading, shown with its share read", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  await turnPastPage(page, 2);
  const read = Math.round((((await footerPage(page)) - 1) / 23) * 100);

  await backToLibrary(page);

  const card = bookCard(page, "Numbered Lines");
  await expect(card).toContainText(`${read}%`);
  await expect(card).not.toContainText("New");
  await expect(card.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(read));
});

test("the last Screen offers Mark as finished, which files the Book as Finished", async ({
  page,
}) => {
  await importBook(page, NO_COVER);
  await openBook(page, "A Book Without a Cover");
  await expect(page.getByRole("button", { name: "Mark as finished" })).toBeHidden();
  await turnToLastScreen(page);

  await page.getByRole("button", { name: "Mark as finished" }).click();

  await expect(page).toHaveURL(/\/book\/[\w-]+\/finished$/);
  // Back on the last Screen, it says Finished instead of offering the button.
  await page.goBack();
  await expect(footer(page)).toContainText("Page ");
  await expect(page.getByRole("button", { name: "Mark as finished" })).toBeHidden();
  await expect(page.getByText("Finished", { exact: true })).toBeVisible();
  await backToLibrary(page);
  await expect(bookCard(page, "A Book Without a Cover")).toContainText("Finished");
});

test("reading a Finished Book again sets it back to Reading", async ({ page }) => {
  await importBook(page, NO_COVER);
  await openBook(page, "A Book Without a Cover");
  await turnToLastScreen(page);
  await page.getByRole("button", { name: "Mark as finished" }).click();
  await expect(page).toHaveURL(/\/book\/[\w-]+\/finished$/);
  await backToLibrary(page);
  // A Finished Book leaves the continue-reading band.
  await expect(continueCard(page)).toHaveCount(0);

  // Read again (from the Book's page) alone keeps it Finished.
  await openBook(page, "A Book Without a Cover");
  await backToLibrary(page);
  await expect(bookCard(page, "A Book Without a Cover")).toContainText("Finished");
  await expect(continueCard(page)).toHaveCount(0);

  // Read again opens the first Screen; turning on from it is a Page turn.
  await openBook(page, "A Book Without a Cover");
  const opening = (await footer(page).textContent()) ?? "";
  await expect(async () => {
    await page.keyboard.press("ArrowRight");
    await expect(footer(page)).not.toHaveText(opening, { timeout: 1_000 });
  }).toPass();
  await expect(page.getByText("Finished", { exact: true })).toBeHidden();
  await backToLibrary(page);

  await expect(bookCard(page, "A Book Without a Cover")).not.toContainText("Finished");
  await expect(bookCard(page, "A Book Without a Cover")).toContainText("%");
  await expect(continueCard(page)).toContainText("A Book Without a Cover");
});

test("the opening state shows the cover, chapter and Page while pages are laid out", async ({
  page,
}) => {
  await importBook(page, NUMBERED);

  const first = await openingStateTexts(page, () => openBook(page, "Numbered Lines"));
  expect(first.join("|")).toContain("Numbered Lines");
  expect(first.join("|")).toContain("Chapter 1, page 1");
  expect(first.join("|")).toContain("Laying out pages");

  await turnPastPage(page, 2);
  const pageNumber = await footerPage(page);
  await backToLibrary(page);
  const again = await openingStateTexts(page, () => openBook(page, "Numbered Lines"));
  expect(again.join("|")).toContain(`Chapter 1, page ${pageNumber}`);
});

test("the continue-reading card shows the last-opened Book and resumes it", async ({ page }) => {
  await importBook(page, NUMBERED);
  await expect(continueCard(page)).toHaveCount(0);
  await openBook(page, "Numbered Lines");
  await turnPastPage(page, 1);
  const pageNumber = await footerPage(page);

  await backToLibrary(page);

  const card = continueCard(page);
  await expect(card).toContainText("Numbered Lines");
  await expect(card).toContainText(`Chapter 1, page ${pageNumber} of 24`);
  await expect(card.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    String(Math.round(((pageNumber - 1) / 23) * 100)),
  );
  // Its Generated cover carries the title hand-lettered.
  await expect(card.getByText("Numbered Lines")).toHaveCount(2);
  await expectNoSeriousAxeIssues(page);
  await card.getByRole("link", { name: "Resume" }).click();
  await expect(footer(page)).toContainText(`Page ${pageNumber} of 24`);
});

test("wide screens show a row of recent Books; phones leave it out", async ({ page }) => {
  await importBook(page, TIME_MACHINE);
  await openBook(page, "The Time Machine");
  await backToLibrary(page);

  const recent = page.getByRole("region", { name: "Recent books" });
  if ((page.viewportSize()?.width ?? 0) >= 768) {
    await expect(recent.getByRole("link", { name: /The Time Machine/ })).toBeVisible();
    await recent.getByRole("link", { name: /The Time Machine/ }).click();
    await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  } else {
    await expect(recent).toBeHidden();
  }
});

test("the library with reading progress has no serious accessibility issues", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  await turnPastPage(page, 1);
  await backToLibrary(page);
  await expect(continueCard(page)).toBeVisible();

  await expectNoSeriousAxeIssues(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
