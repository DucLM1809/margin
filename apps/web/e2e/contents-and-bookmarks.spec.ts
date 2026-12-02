import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Frame, type Page } from "@playwright/test";
import path from "node:path";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const NUMBERED = path.join(FIXTURES, "synthetic/numbered-lines.epub");

async function importAndOpen(page: Page) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();
  await (await chooser).setFiles(NUMBERED);
  // Choosing files opens the import queue; go back once the Book is added.
  await page.getByRole("link", { name: "Go to your library" }).click();
  const books = page.getByRole("list", { name: "Books" }).getByRole("listitem");
  await expect(books).toHaveCount(1);
  await books.getByRole("link").click();
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(footer(page)).toContainText("Page ");
}

const footer = (page: Page) => page.getByRole("contentinfo");
const readerArea = (page: Page) => page.getByRole("main");
const contents = (page: Page) => page.getByRole("dialog", { name: "Contents" });
const chapters = (page: Page) =>
  contents(page).getByRole("region", { name: "Chapters" }).getByRole("listitem");
const bookmarkList = (page: Page) => contents(page).getByRole("region", { name: "Bookmarks" });
const bookmarkToggle = (page: Page) => page.getByRole("button", { name: "Bookmark this screen" });

async function openContents(page: Page) {
  await page.getByRole("button", { name: "Contents" }).click();
  await expect(contents(page)).toBeVisible();
}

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

/** The number of the first numbered-lines line on screen, or 0 while a section is swapped in. */
async function firstLineOnScreen(page: Page): Promise<number> {
  try {
    const area = await readerArea(page).boundingBox();
    const frame = await bookFrame(page);
    const frameBox = await (await frame.frameElement()).boundingBox();
    if (!area || !frameBox) return 0;
    const lines = await frame.evaluate(() =>
      [...document.querySelectorAll("p[id^='line-']")].map((p) => {
        const rect = p.getBoundingClientRect();
        return { n: Number(p.id.slice("line-".length)), x: (rect.left + rect.right) / 2 };
      }),
    );
    return (
      lines.find(({ x }) => frameBox.x + x > area.x && frameBox.x + x < area.x + area.width)?.n ?? 0
    );
  } catch {
    return 0;
  }
}

/** Turn forward one Screen and wait for it to show. */
async function turnForward(page: Page) {
  const before = await firstLineOnScreen(page);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => firstLineOnScreen(page)).not.toBe(before);
}

test("the contents list every chapter with its start Page and mark the one being read", async ({
  page,
}) => {
  await importAndOpen(page);

  await openContents(page);

  await expect(chapters(page)).toHaveCount(3);
  await expect(chapters(page).nth(0)).toContainText("Chapter 1");
  await expect(chapters(page).nth(0)).toContainText("Page 1");
  await expect(chapters(page).nth(1)).toContainText("Chapter 2");
  await expect(chapters(page).nth(1)).toContainText("Page 8");
  await expect(chapters(page).nth(2)).toContainText(/Chapter 3.*Page \d+/);
  await expect(chapters(page).nth(0)).toContainText("Reading");
  await expect(contents(page).getByText("Reading", { exact: true })).toHaveCount(1);
  await expect(chapters(page).nth(0).getByRole("button")).toBeFocused();
});

test("choosing a chapter opens the reader at its start", async ({ page }) => {
  await importAndOpen(page);
  await openContents(page);

  await chapters(page).nth(1).getByRole("button").click();

  await expect(contents(page)).toBeHidden();
  await expect(footer(page)).toContainText("Page 8 of 24");
  await expect.poll(() => firstLineOnScreen(page)).toBe(151);
  await openContents(page);
  await expect(chapters(page).nth(1)).toContainText("Reading");
  await expect(chapters(page).nth(0)).not.toContainText("Reading");
});

test("a jump to a chapter is the Reading position after a reload", async ({ page }) => {
  await importAndOpen(page);
  await openContents(page);
  await chapters(page).nth(1).getByRole("button").click();
  await expect(footer(page)).toContainText("Page 8 of 24");

  await page.reload();

  await expect(footer(page)).toContainText("Page 8 of 24");
  await expect.poll(() => firstLineOnScreen(page)).toBe(151);
});

test("with no Bookmarks, the list says so", async ({ page }) => {
  await importAndOpen(page);

  await openContents(page);

  await expect(bookmarkList(page)).toContainText("No bookmarks yet");
  await expect(bookmarkList(page).getByRole("listitem")).toHaveCount(0);
});

test("the bookmark button marks the current Screen, listed with its Page and a snippet", async ({
  page,
}) => {
  await importAndOpen(page);
  await turnForward(page);
  await turnForward(page);
  const pageNumber = await footerPage(page);
  const line = await firstLineOnScreen(page);
  await expect(bookmarkToggle(page)).toHaveAttribute("aria-pressed", "false");

  await bookmarkToggle(page).click();

  await expect(bookmarkToggle(page)).toHaveAttribute("aria-pressed", "true");
  await openContents(page);
  const marks = bookmarkList(page).getByRole("listitem");
  await expect(marks).toHaveCount(1);
  await expect(marks).toContainText(`Page ${pageNumber}`);
  await expect(marks).toContainText(`Line ${line}`);
  await expect(bookmarkList(page)).not.toContainText("No bookmarks yet");
});

test("the bookmark button shows whether the Screen has a Bookmark, and removes it", async ({
  page,
}) => {
  await importAndOpen(page);
  await turnForward(page);
  await bookmarkToggle(page).click();
  await expect(bookmarkToggle(page)).toHaveAttribute("aria-pressed", "true");

  await turnForward(page);
  await expect(bookmarkToggle(page)).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("ArrowLeft");
  await expect(bookmarkToggle(page)).toHaveAttribute("aria-pressed", "true");

  await bookmarkToggle(page).click();

  await expect(bookmarkToggle(page)).toHaveAttribute("aria-pressed", "false");
  await openContents(page);
  await expect(bookmarkList(page)).toContainText("No bookmarks yet");
});

test("choosing a Bookmark jumps to it, and Bookmarks survive a reload", async ({ page }) => {
  await importAndOpen(page);
  await turnForward(page);
  await turnForward(page);
  const pageNumber = await footerPage(page);
  const line = await firstLineOnScreen(page);
  await bookmarkToggle(page).click();
  await expect(bookmarkToggle(page)).toHaveAttribute("aria-pressed", "true");
  for (let turn = 0; turn < 3; turn++) await turnForward(page);
  await expect(bookmarkToggle(page)).toHaveAttribute("aria-pressed", "false");

  await page.reload();
  await expect(footer(page)).toContainText("Page ");
  await openContents(page);
  await bookmarkList(page).getByRole("button").click();

  await expect(contents(page)).toBeHidden();
  await expect(footer(page)).toContainText(`Page ${pageNumber} of 24`);
  await expect.poll(() => firstLineOnScreen(page)).toBe(line);
  await expect(bookmarkToggle(page)).toHaveAttribute("aria-pressed", "true");
});

test("Escape closes the contents and returns focus to the Contents button", async ({ page }) => {
  await importAndOpen(page);
  await openContents(page);

  await page.keyboard.press("Escape");

  await expect(contents(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Contents" })).toBeFocused();
});

test("the contents sheet has no serious accessibility issues", async ({ page }) => {
  await importAndOpen(page);
  await bookmarkToggle(page).click();
  await openContents(page);
  await expect(bookmarkList(page).getByRole("listitem")).toHaveCount(1);
  // Measured mid-fade, the sheet's colours would be its background's.
  await contents(page).evaluate((sheet) =>
    Promise.all(sheet.getAnimations().map((animation) => animation.finished)),
  );

  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});
