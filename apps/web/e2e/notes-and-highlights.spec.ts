import { expect, test, type Page } from "@playwright/test";
import { isDesktop, notesHeading, notesLink } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import { bookFrame, highlight, highlightBar, tap } from "./highlighting";
import { importAndOpen } from "./library";

const footer = (page: Page) => page.getByRole("contentinfo");
const filters = (page: Page) => page.getByRole("group", { name: "Filter by book" });
const chip = (page: Page, name: string | RegExp) => filters(page).getByRole("button", { name });
const bookSection = (page: Page, title: string) => page.getByRole("region", { name: title });
const items = (page: Page) => page.getByRole("article");
const contents = (page: Page) => page.getByRole("dialog", { name: "Contents" });

/** Jump to a chapter of the open Book from Contents, and wait for its Page in the footer. */
async function jumpToChapter(page: Page, { index, page: start }: { index: number; page: number }) {
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await contents(page)
    .getByRole("region", { name: "Chapters" })
    .getByRole("listitem")
    .nth(index)
    .getByRole("button")
    .click();
  await expect(footer(page)).toContainText(`Page ${start} of 24`);
}

/** Numbers of the numbered-lines lines on screen; empty while a section is swapped in. */
async function linesOnScreen(page: Page): Promise<number[]> {
  try {
    const area = await page.getByRole("main").boundingBox();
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

/** Delete every Book file from the Device's storage, as if it had been cleared. */
async function deleteBookFiles(page: Page) {
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    for await (const dir of root.values()) {
      if (dir.kind !== "directory") continue;
      for await (const file of dir.values()) {
        if (file.kind === "file" && file.name.endsWith(".epub")) await dir.removeEntry(file.name);
      }
    }
  });
}

async function expectNoHorizontalScroll(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
}

test("with no Highlights, the screen says how to make one", async ({ page }) => {
  await page.goto("/library");

  await notesLink(page).click();

  await expect(page).toHaveURL(/\/notes$/);
  await expect(notesHeading(page)).toBeVisible();
  await expect(notesLink(page)).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("No highlights yet")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Your marked passages collect here" }),
  ).toBeVisible();
  if (isDesktop(page)) {
    // Each step after its number, which is drawn for the eye only.
    await expect(page.getByRole("main").getByRole("listitem")).toHaveText([
      /Open any book in your library\.$/,
      /Select a sentence with your mouse\.$/,
      /Pick a colour, or write a note in the margin\.$/,
    ]);
  } else {
    await expect(
      page.getByText("While reading, press and hold a sentence, then pick a colour or add a note."),
    ).toBeVisible();
  }
  await expect(filters(page)).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await expectNoSeriousAxeIssues(page);

  await page.getByRole("link", { name: "Open a book" }).click();
  await expect(page).toHaveURL(/\/library$/);
});

test.describe("with Highlights", () => {
  test.beforeEach(async ({ page }) => {
    await importAndOpen(page);
  });

  test("lists them under their Book in text order, each with colour, place, text and Note", async ({
    page,
  }) => {
    // Made out of text order: the later line first.
    await highlight(page, { line: 5, words: "lazy dog", colour: "Pink" });
    await highlight(page, { line: 2, words: "quick brown", colour: "Green" });
    await tap(page, { line: 2, words: "quick brown" });
    await highlightBar(page).getByRole("button", { name: "Note" }).click();
    await page.getByRole("textbox", { name: "Note on “quick brown”" }).fill("Every letter, once.");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Note saved to Notes")).toBeVisible();

    await page.goto("/notes");

    await expect(page.getByText("2 highlights across 1 book")).toBeVisible();
    await expect(chip(page, /^All/)).toHaveText("All 2");
    await expect(chip(page, /^All/)).toHaveAttribute("aria-pressed", "true");
    await expect(chip(page, /^Numbered Lines/)).toHaveText("Numbered Lines 2");
    const section = bookSection(page, "Numbered Lines");
    // A phone names the Book on each card instead of over them.
    if (isDesktop(page)) await expect(section.getByText("Margin Fixtures")).toBeVisible();
    else await expect(section.getByRole("article").first()).toContainText("Numbered Lines");
    await expect(items(page)).toHaveCount(2);
    const [first, second] = [items(page).nth(0), items(page).nth(1)];
    await expect(first).toContainText("Green · Chapter 1, page 1");
    await expect(first.getByRole("blockquote")).toHaveText("quick brown");
    await expect(first).toContainText("Your note");
    await expect(first).toContainText("Every letter, once.");
    await expect(first.getByRole("link", { name: "Open in book" })).toBeVisible();
    await expect(second).toContainText("Pink · Chapter 1, page 1");
    await expect(second.getByRole("blockquote")).toHaveText("lazy dog");
    await expect(second).not.toContainText("Your note");
    await expectNoHorizontalScroll(page);
    await expectNoSeriousAxeIssues(page);
  });

  test("a chip shows one Book's Highlights, and ?book= chooses it", async ({ page }) => {
    await highlight(page, { line: 2, words: "quick brown", colour: "Yellow" });
    const bookId = /\/read\/([\w-]+)/.exec(page.url())?.[1] ?? "";

    await page.goto(`/notes?book=${bookId}`);

    await expect(chip(page, /^Numbered Lines/)).toHaveAttribute("aria-pressed", "true");
    await expect(chip(page, /^All/)).toHaveAttribute("aria-pressed", "false");
    await expect(items(page)).toHaveCount(1);

    await chip(page, /^All/).click();

    await expect(page).toHaveURL(/\/notes$/);
    await expect(chip(page, /^All/)).toHaveAttribute("aria-pressed", "true");

    await chip(page, /^Numbered Lines/).click();

    await expect(page).toHaveURL(new RegExp(`/notes\\?book=${bookId}$`));

    // A Book with no Highlights, or none at all, leaves every Book shown.
    await page.goto("/notes?book=no-such-book");
    await expect(chip(page, /^All/)).toHaveAttribute("aria-pressed", "true");
    await expect(items(page)).toHaveCount(1);
  });

  test("Open in book opens the reader on the Screen holding the Highlight", async ({ page }) => {
    await jumpToChapter(page, { index: 1, page: 8 });
    await highlight(page, { line: 151, words: "quick brown", colour: "Yellow" });
    // Read on from elsewhere, so the Reading position is not at the Highlight.
    await jumpToChapter(page, { index: 0, page: 1 });

    await page.goto("/notes");
    await expect(items(page).first()).toContainText("Yellow · Chapter 2, page 8");
    await items(page).first().getByRole("link", { name: "Open in book" }).click();

    await expect(footer(page)).toContainText("Page 8 of 24");
    await expect.poll(() => linesOnScreen(page)).toContain(151);
    // The address no longer names the Highlight, so a reload opens at the Reading position.
    await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  });

  test("a Removed Book's Highlights stay listed, not on this Device, with a hint to import it again", async ({
    page,
  }) => {
    await highlight(page, { line: 2, words: "quick brown", colour: "Yellow" });
    await deleteBookFiles(page);
    await page.reload();
    await page.getByRole("button", { name: "Remove from library" }).click();
    await expect(page.getByText("Numbered Lines removed from your library")).toBeVisible();

    await page.goto("/notes");

    await expect(page.getByText("1 highlight across 1 book")).toBeVisible();
    const item = items(page).first();
    await expect(item.getByRole("blockquote")).toHaveText("quick brown");
    await expect(item).toContainText("Not on this device");
    await expect(item).toContainText("Import its EPUB again to open it here.");
    await expect(item.getByRole("link", { name: "Open in book" })).toHaveCount(0);
    await expectNoSeriousAxeIssues(page);
  });

  test("works offline", async ({ page, context }) => {
    await highlight(page, { line: 2, words: "quick brown", colour: "Yellow" });
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);

    await page.goto("/notes");

    await expect(page.getByText("1 highlight across 1 book")).toBeVisible();
    await expect(items(page).first().getByRole("blockquote")).toHaveText("quick brown");
  });
});
