import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Frame, type Page } from "@playwright/test";
import path from "node:path";
import { isWide, settled } from "./reader-layout";
import { readFromDetail } from "./book-detail-page";
import { chooseFilesButton, isDesktop } from "./app-layout";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const NUMBERED = path.join(FIXTURES, "synthetic/numbered-lines.epub");

async function importAndOpen(page: Page) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();
  await (await chooser).setFiles(NUMBERED);
  // Choosing files opens the import queue; go back once the Book is added.
  await page.getByRole("link", { name: "Go to library" }).click();
  const books = page.getByRole("list", { name: "Books" }).getByRole("listitem");
  await expect(books).toHaveCount(1);
  await books.getByRole("link").click();
  await readFromDetail(page);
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
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await expect(contents(page)).toBeVisible();
}

/** Open the contents at their Bookmarks: on phones (ReaderToc) a tab of their own. */
async function openBookmarks(page: Page) {
  await openContents(page);
  if (isDesktop(page)) return;
  await contents(page)
    .getByRole("group", { name: "Show" })
    .getByRole("button", { name: "Bookmarks" })
    .click();
}

/** The Page number the footer shows. */
async function footerPage(page: Page): Promise<number> {
  return Number(/Page (\d+) of/.exec((await footer(page).textContent()) ?? "")?.[1]);
}

/** The Page of each saved Reading position, read straight from the library's storage. */
function savedPages(page: Page): Promise<unknown[]> {
  return page.evaluate(
    () =>
      new Promise<unknown[]>((resolve, reject) => {
        const request = indexedDB.open("margin");
        request.onerror = () => reject(new Error("Couldn't open the library"));
        request.onsuccess = () => {
          const db = request.result;
          const all = db.transaction("readingPositions").objectStore("readingPositions").getAll();
          all.onerror = () => reject(new Error("Couldn't read Reading positions"));
          all.onsuccess = () => {
            db.close();
            const records: unknown[] = all.result;
            resolve(
              records.map((record) =>
                typeof record === "object" && record !== null && "page" in record
                  ? record.page
                  : null,
              ),
            );
          };
        };
      }),
  );
}

/** The iframe holding the Book's current section. */
async function bookFrame(page: Page): Promise<Frame> {
  const current = () => page.frames().findLast((frame) => frame.url().startsWith("blob:"));
  await expect.poll(() => current() !== undefined).toBe(true);
  const frame = current();
  if (!frame) throw new Error("No book frame");
  return frame;
}

/** Numbers of the numbered-lines lines on screen, in order; empty while a section is swapped in. */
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

/** Pick a Theme in the Text & theme sheet, then close it. */
async function chooseTheme(page: Page, theme: "Day" | "Paper" | "Night") {
  await page.getByRole("button", { name: "Text and theme", exact: true }).click();
  const radio = page
    .getByRole("group", { name: "Theme" })
    .getByRole("radio", { name: theme, exact: true });
  await radio.check();
  await expect(radio).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Text and theme" })).toBeHidden();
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
  // The reader saves without waiting; a reload before the write commits aborts it.
  await expect.poll(() => savedPages(page)).toEqual([8]);

  await page.reload();

  await expect(footer(page)).toContainText("Page 8 of 24");
  await expect.poll(() => firstLineOnScreen(page)).toBe(151);
});

test("with no Bookmarks, the list says how to make one, in hand lettering", async ({ page }) => {
  await importAndOpen(page);

  await openBookmarks(page);

  const hint = bookmarkList(page).getByText(
    isDesktop(page)
      ? "No bookmarks yet. Use the bookmark button in the top bar."
      : "No bookmarks yet",
    { exact: true },
  );
  await expect(hint).toBeVisible();
  await expect(hint).toHaveCSS("font-family", /^"?Gochi Hand/);
  await expect(bookmarkList(page).getByRole("listitem")).toHaveCount(0);
});

test("Contents is a side panel left of the page on a wide window, a bottom sheet on a narrow one", async ({
  page,
}) => {
  await importAndOpen(page);
  const before = await readerArea(page).boundingBox();

  await openContents(page);
  // A bottom sheet measured mid-rise would sit below the window's edge.
  await settled(contents(page));

  const viewport = page.viewportSize();
  const panel = await contents(page).boundingBox();
  if (!viewport || !panel || !before) throw new Error("Reader not laid out");
  if (isWide(page)) {
    // Beside the page, top bar to footer, and the page narrows to make room.
    await expect.poll(async () => (await readerArea(page).boundingBox())?.x).toBeGreaterThan(0);
    const area = await readerArea(page).boundingBox();
    if (!area) throw new Error("Reader not laid out");
    expect(panel.x).toBe(0);
    expect(panel.x + panel.width).toBeLessThanOrEqual(area.x);
    expect(panel.y).toBe(area.y);
    expect(panel.height).toBe(area.height);
    expect(area.width).toBeLessThan(before.width);
    const chrome = await page
      .getByRole("banner")
      .evaluate((bar) => getComputedStyle(bar).backgroundColor);
    await expect(contents(page)).toHaveCSS("background-color", chrome);
    await expect(contents(page)).toHaveCSS("border-right-width", "1px");
  } else {
    expect(Math.round(panel.y + panel.height)).toBe(viewport.height);
    expect(await readerArea(page).boundingBox()).toEqual(before);
  }
});

test("opening and closing Contents keeps the Reading position", async ({ page }) => {
  await importAndOpen(page);
  for (let turn = 0; turn < 3; turn++) await turnForward(page);
  const pageNumber = await footerPage(page);
  const line = await firstLineOnScreen(page);
  const width = async () => (await readerArea(page).boundingBox())?.width;
  const before = await width();

  await openContents(page);
  if (isWide(page)) await expect.poll(width).toBeLessThan(before ?? 0);
  await expect.poll(() => linesOnScreen(page)).toContain(line);
  await expect(footer(page)).toContainText(`Page ${pageNumber} of 24`);

  // The phone's sheet is modal: Escape closes it, as the top bar behind it is out of reach.
  if (isDesktop(page)) await page.getByRole("button", { name: "Contents", exact: true }).click();
  else await page.keyboard.press("Escape");
  await expect(contents(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Contents", exact: true })).toBeFocused();
  await expect.poll(width).toBe(before);
  await expect.poll(() => linesOnScreen(page)).toContain(line);
  await expect(footer(page)).toContainText(`Page ${pageNumber} of 24`);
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
  await openBookmarks(page);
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
  await openBookmarks(page);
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
  await openBookmarks(page);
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
  await expect(page.getByRole("button", { name: "Contents", exact: true })).toBeFocused();
});

// The phone's contents sheet is modal.
test(
  "Escape closes the contents with focus outside them, focus back on Contents",
  { tag: "@desktop" },
  async ({ page }) => {
    await importAndOpen(page);
    await openContents(page);
    // Non-modal: the reader can use the top bar while the contents stay open.
    await bookmarkToggle(page).click();
    await expect(bookmarkList(page).getByRole("listitem")).toHaveCount(1);
    await expect(bookmarkToggle(page)).toBeFocused();

    await page.keyboard.press("Escape");

    await expect(contents(page)).toBeHidden();
    await expect(page.getByRole("button", { name: "Contents", exact: true })).toBeFocused();
  },
);

for (const theme of ["Day", "Paper", "Night"] as const) {
  for (const marked of [false, true]) {
    test(`Contents has no serious accessibility issues in ${theme}, ${marked ? "with a Bookmark" : "with no Bookmarks"}`, async ({
      page,
    }) => {
      await importAndOpen(page);
      await chooseTheme(page, theme);
      if (marked) {
        await bookmarkToggle(page).click();
        await expect(bookmarkToggle(page)).toHaveAttribute("aria-pressed", "true");
      }
      await openBookmarks(page);
      await expect(bookmarkList(page).getByRole("listitem")).toHaveCount(marked ? 1 : 0);
      // Measured mid-fade, the sheet's colours would be its background's.
      await settled(contents(page));

      const { violations } = await new AxeBuilder({ page }).analyze();
      const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(
        serious.map((v) => `${v.id}: ${v.help} ${v.nodes.map((n) => n.html).join(" | ")}`),
      ).toEqual([]);
    });
  }
}
