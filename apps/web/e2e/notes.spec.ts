import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeIssues } from "./axe";
import {
  bookFrame,
  dragOver,
  highlight,
  highlightBar,
  selectionBar,
  swatch,
  tap,
  wordsBox,
} from "./highlighting";
import { isDesktop } from "./app-layout";
import { importAndOpen } from "./library";
import { isWide, MARGIN_NOTES_MIN_WIDTH, settled } from "./reader-layout";

/** A window wide enough for margin columns beside a Spread. */
const MARGIN_WINDOW = { width: 1600, height: 900 };

const footer = (page: Page) => page.getByRole("contentinfo");
const leftMargin = (page: Page) => page.getByRole("region", { name: "Notes beside the left page" });
const rightMargin = (page: Page) =>
  page.getByRole("region", { name: "Notes beside the right page" });
const noteField = (page: Page, passage: string) =>
  page.getByRole("textbox", { name: `Note on “${passage}”` });
const noteMarker = (page: Page, passage: string) =>
  page.getByRole("button", { name: `Note on “${passage}”` });
// The phone's is headed "Note in the margin" (ReaderSelect).
const noteSheet = (page: Page) => page.getByRole("dialog", { name: /^Note( in the margin)?$/ });
const toast = (page: Page) => page.getByRole("status").filter({ hasText: "Note saved to Notes" });

interface SavedHighlight {
  colour: unknown;
  text: unknown;
  note: unknown;
}

/** The Highlights saved in the library and not deleted, oldest first, with their Notes, read straight from its storage. */
async function savedHighlights(page: Page): Promise<SavedHighlight[]> {
  const records = await page.evaluate(
    () =>
      new Promise<unknown[]>((resolve, reject) => {
        const request = indexedDB.open("margin");
        request.onerror = () => reject(new Error("Couldn't open the library"));
        request.onsuccess = () => {
          const db = request.result;
          const all = db.transaction("highlights").objectStore("highlights").getAll();
          all.onerror = () => reject(new Error("Couldn't read Highlights"));
          all.onsuccess = () => {
            db.close();
            resolve(all.result);
          };
        };
      }),
  );
  const field = (record: unknown, key: string): unknown =>
    typeof record === "object" && record !== null && key in record
      ? Reflect.get(record, key)
      : undefined;
  return (
    records
      // A deleted Highlight stays stored, marked deleted, until Sync tells other Devices.
      .filter((record) => typeof field(record, "deletedAt") !== "number")
      .map((record) => ({ record, createdAt: Number(field(record, "createdAt")) }))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(({ record }) => ({
        colour: field(record, "colour"),
        text: field(record, "text"),
        note: field(record, "note") ?? null,
      }))
  );
}

/** The numbers of the lines on the Screen showing, in order. */
async function linesOnScreen(page: Page): Promise<number[]> {
  const frame = await bookFrame(page);
  const frameBox = await (await frame.frameElement()).boundingBox();
  const area = await page.getByTestId("page-frame").boundingBox();
  if (!frameBox || !area) return [];
  return frame.evaluate(
    ({ left, right }) =>
      [...document.querySelectorAll("p[id^='line-']")].flatMap((p) => {
        const rect = p.getBoundingClientRect();
        const x = (rect.left + rect.right) / 2;
        return x > left && x < right ? [Number(p.id.slice("line-".length))] : [];
      }),
    { left: area.x - frameBox.x, right: area.x + area.width - frameBox.x },
  );
}

/** The first line on the right Screen of a Spread. */
async function firstLineOnRightScreen(page: Page): Promise<number> {
  const frame = await bookFrame(page);
  const frameBox = await (await frame.frameElement()).boundingBox();
  const area = await page.getByTestId("page-frame").boundingBox();
  if (!frameBox || !area) throw new Error("No page frame");
  const middle = area.x + area.width / 2 - frameBox.x;
  const right = area.x + area.width - frameBox.x;
  const line = await frame.evaluate(
    ({ middle, right }) =>
      [...document.querySelectorAll("p[id^='line-']")].find((p) => {
        const rect = p.getBoundingClientRect();
        return rect.left > middle && rect.right < right;
      })?.id,
    { middle, right },
  );
  if (!line) throw new Error("No right Screen");
  return Number(line.slice("line-".length));
}

/** Highlight some words, then write a Note on them from the Highlight popover and save it. */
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

/**
 * Show a just saved Note with Edit note. On phones saving closes the sheet
 * (ReaderSelect), so its marker opens it again; elsewhere it stays shown.
 */
async function showSavedNote(page: Page, passage: string) {
  if (!isDesktop(page)) await noteMarker(page, passage).click();
  await expect(page.getByRole("button", { name: "Edit note" })).toBeFocused();
}

test.describe("at any width", () => {
  test.beforeEach(async ({ page }) => {
    await importAndOpen(page);
  });

  test("Note on text not highlighted yet makes a Yellow Highlight and opens the note field", async ({
    page,
  }) => {
    await dragOver(page, { line: 2, words: "quick brown fox" });

    await selectionBar(page).getByRole("button", { name: "Note" }).click();

    const field = noteField(page, "quick brown fox");
    await expect(field).toBeFocused();
    await expect(selectionBar(page)).toBeHidden();
    await expect
      .poll(() => savedHighlights(page))
      .toEqual([{ colour: "YELLOW", text: "quick brown fox", note: null }]);
    // Save stays disabled while the note is empty, or only spaces.
    const save = page.getByRole("button", { name: "Save" });
    await expect(save).toBeDisabled();
    await field.fill("   ");
    await expect(save).toBeDisabled();

    await page.getByRole("button", { name: "Cancel" }).click();

    await expect(field).toBeHidden();
    // Cancel keeps the Highlight.
    expect(await savedHighlights(page)).toEqual([
      { colour: "YELLOW", text: "quick brown fox", note: null },
    ]);
  });

  test("saving says where the Note went and offers Edit note, which edits it", async ({ page }) => {
    const lines = await linesOnScreen(page);
    await dragOver(page, { line: 2, words: "quick brown fox" });
    await selectionBar(page).getByRole("button", { name: "Note" }).click();
    await noteField(page, "quick brown fox").fill("Every letter, once.");
    await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();

    await page.getByRole("button", { name: "Save" }).click();

    await expect(toast(page)).toBeVisible();
    await showSavedNote(page, "quick brown fox");
    const edit = page.getByRole("button", { name: "Edit note" });
    await expect(page.getByText("Every letter, once.")).toBeVisible();
    await expect
      .poll(() => savedHighlights(page))
      .toEqual([{ colour: "YELLOW", text: "quick brown fox", note: "Every letter, once." }]);

    await edit.click();
    const field = noteField(page, "quick brown fox");
    await expect(field).toHaveValue("Every letter, once.");
    await field.fill("A pangram.");
    await page.getByRole("button", { name: "Save" }).click();

    await showSavedNote(page, "quick brown fox");
    await expect(page.getByText("A pangram.")).toBeVisible();
    await expect
      .poll(async () => (await savedHighlights(page)).map(({ note }) => note))
      .toEqual(["A pangram."]);
    // Opening, writing and saving a Note never moved the Screen.
    await expect(footer(page)).toContainText("Page 1 of 24");
    expect(await linesOnScreen(page)).toEqual(lines);
  });

  test("tapping a Highlight with a Note offers Edit note", async ({ page }) => {
    await writeNote(page, { line: 2, words: "quick brown fox", note: "Seen before." });
    await page.keyboard.press("Escape");

    await tap(page, { line: 2, words: "brown" });
    await highlightBar(page).getByRole("button", { name: "Edit note" }).click();

    await expect(noteField(page, "quick brown fox")).toHaveValue("Seen before.");
  });

  test("deleting a Highlight deletes its Note", async ({ page }) => {
    await writeNote(page, { line: 2, words: "quick brown fox", note: "Short-lived." });
    await page.keyboard.press("Escape");

    await tap(page, { line: 2, words: "brown" });
    await highlightBar(page).getByRole("button", { name: "Delete" }).click();

    await expect.poll(() => savedHighlights(page)).toEqual([]);
    await expect(page.getByText("Short-lived.")).toBeHidden();
    await expect(noteMarker(page, "quick brown fox")).toBeHidden();
  });

  test("a Note can be deleted, keeping its Highlight", async ({ page }) => {
    await writeNote(page, { line: 2, words: "quick brown fox", note: "Second thoughts." });
    await showSavedNote(page, "quick brown fox");
    await page.getByRole("button", { name: "Edit note" }).click();

    await page.getByRole("button", { name: "Delete note" }).click();

    await expect
      .poll(() => savedHighlights(page))
      .toEqual([{ colour: "GREEN", text: "quick brown fox", note: null }]);
    await expect(page.getByText("Second thoughts.")).toBeHidden();
  });

  test("keyboard only: select, highlight and write a Note", async ({ page }) => {
    // The Screen's words, from its first: "Chapter 1 Line 1 The quick … dog Line 2 The quick".
    await page.keyboard.press("Shift+ArrowRight");
    await expect(selectionBar(page)).toBeVisible();
    await expect(swatch(selectionBar(page), "Yellow")).toBeFocused();
    for (let word = 0; word < 16; word++) await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press("Shift+ArrowRight");
    await expect(page.getByText("quick brown fox", { exact: true })).toBeAttached();

    // Focus stayed on the first swatch.
    await page.keyboard.press("Tab");
    await expect(swatch(selectionBar(page), "Green")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(() => savedHighlights(page))
      .toEqual([{ colour: "GREEN", text: "quick brown fox", note: null }]);

    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(highlightBar(page).getByRole("button", { name: "Note" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(noteField(page, "quick brown fox")).toBeFocused();
    await page.keyboard.type("Typed, not tapped.");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Save" })).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(toast(page)).toBeVisible();
    if (isDesktop(page))
      await expect(page.getByRole("button", { name: "Edit note" })).toBeFocused();
    await expect
      .poll(async () => (await savedHighlights(page)).map(({ note }) => note))
      .toEqual(["Typed, not tapped."]);
    await expect(footer(page)).toContainText("Page 1 of 24");
  });

  test("the note field and Notes have no serious accessibility issues", async ({ page }) => {
    await dragOver(page, { line: 2, words: "quick brown fox" });
    await selectionBar(page).getByRole("button", { name: "Note" }).click();
    await expect(noteField(page, "quick brown fox")).toBeVisible();
    if (await noteSheet(page).isVisible()) await settled(noteSheet(page));
    await expectNoSeriousAxeIssues(page);

    await noteField(page, "quick brown fox").fill("Checked.");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(toast(page)).toBeVisible();
    await showSavedNote(page, "quick brown fox");
    await settled(toast(page).locator("div"));
    if (await noteSheet(page).isVisible()) await settled(noteSheet(page));
    await expectNoSeriousAxeIssues(page);
  });
});

test.describe("below the margin columns' width", () => {
  test.beforeEach(async ({ page }) => {
    const viewport = page.viewportSize();
    test.skip(
      (viewport?.width ?? 0) >= MARGIN_NOTES_MIN_WIDTH,
      "margin columns are tested at their own width",
    );
    await importAndOpen(page);
  });

  test("a Note shows as a marker at the end of its passage, which opens it in a sheet", async ({
    page,
  }) => {
    const lines = await linesOnScreen(page);
    await writeNote(page, { line: 3, words: "quick brown fox", note: "Marked in the text." });
    // Writing it opened the sheet; it shows the Note once saved (on phones it closes).
    if (isDesktop(page)) {
      await expect(noteSheet(page)).toContainText("Marked in the text.");
      await noteSheet(page).getByRole("button", { name: "Close note" }).click();
    }
    await expect(noteSheet(page)).toBeHidden();
    await expect(leftMargin(page)).toBeHidden();

    const marker = noteMarker(page, "quick brown fox");
    const markerBox = await marker.boundingBox();
    const words = await wordsBox(page, { line: 3, words: "quick brown fox" });
    if (!markerBox) throw new Error("No marker");
    expect(Math.abs(markerBox.x - (words.x + words.width))).toBeLessThan(4);
    // Raised at the end of the passage's line, like a footnote's mark.
    const markerMiddle = markerBox.y + markerBox.height / 2;
    expect(markerMiddle).toBeGreaterThan(words.y);
    expect(markerMiddle).toBeLessThan(words.y + words.height / 2);

    await marker.click();

    await expect(noteSheet(page)).toContainText("Marked in the text.");
    await expect(noteSheet(page).getByRole("button", { name: "Edit note" })).toBeFocused();
    await settled(noteSheet(page));
    await expectNoSeriousAxeIssues(page);
    await page.keyboard.press("Escape");
    await expect(noteSheet(page)).toBeHidden();
    await expect(marker).toBeFocused();
    // Opening, writing and saving a Note in the sheet never moved the Screen.
    expect(await linesOnScreen(page)).toEqual(lines);
  });

  test("a Note's marker leaves with its Screen and comes back with it", async ({ page }) => {
    await writeNote(page, { line: 3, words: "quick brown fox", note: "Here." });
    await page.keyboard.press("Escape");
    const marker = noteMarker(page, "quick brown fox");
    await expect(marker).toBeVisible();
    const lines = await linesOnScreen(page);

    await page.keyboard.press("ArrowRight");
    // A narrow Screen can hold less than a Page, so the lines tell the turn.
    await expect.poll(() => linesOnScreen(page)).not.toEqual(lines);
    await expect(marker).toBeHidden();

    await page.keyboard.press("ArrowLeft");
    await expect(marker).toBeVisible();
  });
});

// Sets its own window width.
test.describe("margin columns", { tag: "@desktop" }, () => {
  test.use({ viewport: MARGIN_WINDOW });

  test.beforeEach(async ({ page }) => {
    await importAndOpen(page);
  });

  test("each Screen's Notes sit in its own margin column, level with their passage", async ({
    page,
  }) => {
    const rightLine = await firstLineOnRightScreen(page);
    await writeNote(page, { line: 3, words: "quick brown fox", note: "On the left." });
    await writeNote(page, {
      line: rightLine + 2,
      words: "lazy dog",
      note: "On the right.",
    });

    const left = leftMargin(page).getByRole("article", { name: "Note on “quick brown fox”" });
    const right = rightMargin(page).getByRole("article", { name: "Note on “lazy dog”" });
    await expect(left).toContainText("On the left.");
    await expect(right).toContainText("On the right.");
    for (const [note, target] of [
      [left, { line: 3, words: "quick brown fox" }],
      [right, { line: rightLine + 2, words: "lazy dog" }],
    ] as const) {
      const noteBox = await note.boundingBox();
      const words = await wordsBox(page, target);
      expect(Math.abs((noteBox?.y ?? 0) - words.y)).toBeLessThan(2);
    }
    // No markers or sheet at this width.
    await expect(noteMarker(page, "quick brown fox")).toBeHidden();
    await expect(noteSheet(page)).toBeHidden();
    await expectNoSeriousAxeIssues(page);
  });

  test("the note field opens in the margin column, and writing never lays the Book out again", async ({
    page,
  }) => {
    const frame = page.getByTestId("page-frame");
    const before = await frame.boundingBox();
    const lines = await linesOnScreen(page);
    await dragOver(page, { line: 4, words: "brown fox" });
    await selectionBar(page).getByRole("button", { name: "Note" }).click();

    const field = leftMargin(page).getByRole("textbox", { name: "Note on “brown fox”" });
    await expect(field).toBeFocused();
    const fieldBox = await field.boundingBox();
    const words = await wordsBox(page, { line: 4, words: "brown fox" });
    expect(Math.abs((fieldBox?.y ?? 0) - words.y)).toBeLessThan(12);
    await field.fill("Written in the margin.");
    await leftMargin(page).getByRole("button", { name: "Save" }).click();

    await expect(toast(page)).toBeVisible();
    await expect(leftMargin(page).getByRole("button", { name: "Edit note" })).toBeFocused();
    expect(await frame.boundingBox()).toEqual(before);
    expect(await linesOnScreen(page)).toEqual(lines);
    await expect(footer(page)).toContainText("Page 1 of 24");
  });

  test("the previous and next buttons stay visible and clickable beside the margin columns", async ({
    page,
  }) => {
    await writeNote(page, { line: 2, words: "quick brown fox", note: "Beside the buttons." });
    const previous = page.getByRole("button", { name: "Previous screen" });
    const next = page.getByRole("button", { name: "Next screen" });

    for (const [button, column] of [
      [previous, leftMargin(page)],
      [next, rightMargin(page)],
    ] as const) {
      await expect(button).toBeVisible();
      const buttonBox = await button.boundingBox();
      const columnBox = await column.boundingBox();
      if (!buttonBox || !columnBox) throw new Error("Not laid out");
      // Side by side, never overlapping.
      expect(
        buttonBox.x + buttonBox.width <= columnBox.x ||
          columnBox.x + columnBox.width <= buttonBox.x,
      ).toBe(true);
    }

    await next.click();
    await expect(footer(page)).not.toContainText("Page 1 of 24");
    await previous.click();
    await expect(footer(page)).toContainText("Page 1 of 24");
  });

  test("opening Contents narrows the reader area to markers, and closing it brings the columns back, keeping the Reading position", async ({
    page,
  }) => {
    await page.keyboard.press("ArrowRight");
    await expect(footer(page)).not.toContainText("Page 1 of 24");
    const footerText = await footer(page).textContent();
    const line = (await linesOnScreen(page))[2];
    if (line === undefined) throw new Error("No lines on screen");
    await writeNote(page, { line, words: "quick brown fox", note: "Moves about." });
    const note = leftMargin(page).getByRole("article", { name: "Note on “quick brown fox”" });
    await expect(note).toBeVisible();
    const lines = await linesOnScreen(page);

    await page.getByRole("button", { name: "Contents", exact: true }).click();

    await expect(page.getByRole("dialog", { name: "Contents" })).toBeVisible();
    await expect(leftMargin(page)).toBeHidden();
    await expect(noteMarker(page, "quick brown fox")).toBeVisible();
    await expect.poll(() => linesOnScreen(page)).toContain(line);
    await expect(footer(page)).toHaveText(footerText ?? "");

    await page.getByRole("button", { name: "Contents", exact: true }).click();

    await expect(note).toBeVisible();
    await expect(noteMarker(page, "quick brown fox")).toBeHidden();
    await expect.poll(() => linesOnScreen(page)).toEqual(lines);
    await expect(footer(page)).toHaveText(footerText ?? "");
  });

  test("the threshold is the reader area's width", async ({ page }) => {
    await writeNote(page, { line: 2, words: "quick brown fox", note: "At the edge." });

    await page.setViewportSize({ width: MARGIN_NOTES_MIN_WIDTH - 1, height: 900 });
    await expect(leftMargin(page)).toBeHidden();
    await expect(noteMarker(page, "quick brown fox")).toBeVisible();

    await page.setViewportSize({ width: MARGIN_NOTES_MIN_WIDTH, height: 900 });
    await expect(leftMargin(page)).toContainText("At the edge.");
    expect(isWide(page)).toBe(true);
  });
});
