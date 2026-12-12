import { expect, test, type Download, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { isDesktop } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import { highlight, highlightBar, selectionBar, swatch, tap, wordsBox } from "./highlighting";
import { importAndOpen } from "./library";

const exportButton = (page: Page) => page.getByRole("button", { name: "Export as Markdown" });
const exportAllButton = (page: Page) =>
  page.getByRole("button", { name: "Export all as Markdown" });
const chip = (page: Page, name: RegExp) =>
  page.getByRole("group", { name: "Filter by book" }).getByRole("button", { name });
const NOTHING = "Nothing to export yet. Highlight a passage in a book first.";

/** Today on this machine's clock, as YYYY-MM-DD: the browser shares its time zone. */
function today(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Click a button that saves a file, and return the file's name and text. */
async function saveFrom(button: ReturnType<Page["getByRole"]>) {
  const downloading = button.page().waitForEvent("download");
  await button.click();
  const download: Download = await downloading;
  const path = await download.path();
  return { filename: download.suggestedFilename(), text: await readFile(path, "utf8") };
}

async function expectNoHorizontalScroll(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
}

test("with no Highlights, Export is disabled with a hint on Notes and in Settings", async ({
  page,
}) => {
  await page.goto("/notes");
  await expect(exportButton(page)).toBeDisabled();
  // A phone's Notes header has room for a shorter hint.
  await expect(exportButton(page)).toHaveAccessibleDescription(
    isDesktop(page) ? NOTHING : "Export opens once you have a highlight",
  );

  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 2, name: "Your notes" })).toBeVisible();
  await expect(exportAllButton(page)).toBeDisabled();
  await expect(exportAllButton(page)).toHaveAccessibleDescription(NOTHING);
  await expectNoHorizontalScroll(page);
  await expectNoSeriousAxeIssues(page);
});

test("a Highlight across paragraphs exports one quote line per paragraph", async ({ page }) => {
  await importAndOpen(page);
  // From "lazy dog." at the end of line 2 to "Line 3. The quick" on the next.
  const from = await wordsBox(page, { line: 2, words: "lazy" });
  const to = await wordsBox(page, { line: 3, words: "quick" });
  await page.mouse.move(from.x + 1, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width - 1, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await swatch(selectionBar(page), "Yellow").click();
  await expect(swatch(highlightBar(page), "Yellow")).toHaveAttribute("aria-pressed", "true");

  await page.goto("/notes");
  const saved = await saveFrom(exportButton(page));

  expect(saved.text).toContain("> lazy dog.\n>\n> Line 3. The quick\n\nPage 1 · Yellow\n");
});

test.describe("with Highlights", () => {
  test.beforeEach(async ({ page }) => {
    await importAndOpen(page);
    await highlight(page, { line: 5, words: "lazy dog", colour: "Pink" });
    await highlight(page, { line: 2, words: "quick brown", colour: "Green" });
    await tap(page, { line: 2, words: "quick brown" });
    await highlightBar(page).getByRole("button", { name: "Note" }).click();
    await page.getByRole("textbox", { name: "Note on “quick brown”" }).fill("Every letter, once.");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Note saved to Notes")).toBeVisible();
  });

  test("Notes exports what the chosen chip shows, as a Markdown file", async ({ page }) => {
    await page.goto("/notes");
    await expectNoSeriousAxeIssues(page);

    const all = await saveFrom(exportButton(page));

    expect(all.filename).toBe(`margin-notes-${today()}.md`);
    expect(all.text).toBe(
      [
        "# Numbered Lines",
        "",
        "*Margin Fixtures*",
        "",
        "> quick brown",
        "",
        "Every letter, once.",
        "",
        "Page 1 · Green",
        "",
        "> lazy dog",
        "",
        "Page 1 · Pink",
        "",
      ].join("\n"),
    );
    await expect(page.getByText("Saved 2 highlights as a Markdown file")).toBeVisible();

    await chip(page, /^Numbered Lines/).click();
    const one = await saveFrom(exportButton(page));

    expect(one.filename).toBe(`Numbered Lines-notes-${today()}.md`);
    expect(one.text).toBe(all.text);
  });

  test("Settings exports every Book's Highlights from Your notes", async ({ page }) => {
    await page.goto("/settings");
    const yourNotes = page.getByRole("region", { name: "Your notes" });
    await expect(yourNotes.getByRole("button", { name: "Export all as Markdown" })).toBeEnabled();
    await expectNoHorizontalScroll(page);
    await expectNoSeriousAxeIssues(page);

    const saved = await saveFrom(yourNotes.getByRole("button", { name: "Export all as Markdown" }));

    expect(saved.filename).toBe(`margin-notes-${today()}.md`);
    expect(saved.text).toContain("> quick brown\n\nEvery letter, once.\n\nPage 1 · Green");
    await expect(page.getByText("Saved 2 highlights as a Markdown file")).toBeVisible();
  });

  test("works offline", async ({ page, context }) => {
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);

    await page.goto("/settings");
    const saved = await saveFrom(exportAllButton(page));

    expect(saved.text).toContain("> lazy dog");
    await expect(page.getByText("Saved 2 highlights as a Markdown file")).toBeVisible();
  });
});
