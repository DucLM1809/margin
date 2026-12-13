import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeIssues } from "./axe";
import {
  dragOver,
  highlightBar,
  longPress,
  noteField,
  noteMarker,
  selectionBar,
  swatch,
  tap,
} from "./highlighting";
import { importAndOpen } from "./library";
import { choose } from "./reading-controls";

// The phone artboard ReaderSelect, below 768 px: the selection popover, the
// note sheet and Note markers.

const THEMES = ["Day", "Paper", "Night"] as const;
const PASSAGE = { line: 3, words: "quick brown fox" };

const noteSheet = (page: Page) => page.getByRole("dialog", { name: "Note in the margin" });
const pageFrame = (page: Page) => page.getByTestId("page-frame");

async function pickTheme(page: Page, theme: (typeof THEMES)[number]) {
  await page.getByRole("button", { name: "Text and theme" }).click();
  await choose(page, { setting: "Theme", option: theme });
  await page.getByRole("button", { name: "Close text and theme" }).click();
}

/** Open the note sheet on a passage from the selection popover. */
async function openNoteSheet(page: Page) {
  await dragOver(page, PASSAGE);
  await selectionBar(page).getByRole("button", { name: "Note", exact: true }).click();
  await expect(noteSheet(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await importAndOpen(page);
});

test("the selection popover is an ink bar across the page frame: three swatches, Note and Copy", async ({
  page,
}) => {
  await longPress(page, { line: 3, words: "brown" });

  const bar = selectionBar(page);
  await expect(bar).toBeVisible();
  const frame = await pageFrame(page).boundingBox();
  const box = await bar.boundingBox();
  if (!frame || !box) throw new Error("No page frame or popover");
  expect(box.x - frame.x).toBeCloseTo(18, 0);
  expect(frame.x + frame.width - (box.x + box.width)).toBeCloseTo(18, 0);
  for (const colour of ["Yellow", "Green", "Pink"]) {
    const swatchBox = await swatch(bar, colour).boundingBox();
    expect(swatchBox?.width).toBeGreaterThanOrEqual(44);
    expect(swatchBox?.height).toBeGreaterThanOrEqual(44);
  }
  await expect(bar.getByRole("button", { name: "Note", exact: true })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Copy" })).toBeVisible();
  // The ink bar: light words on the ink.
  const colours = await bar.evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, ink: style.color };
  });
  expect(colours.background).not.toBe(colours.ink);
  const ink = await page
    .locator("[data-reader-theme]")
    .first()
    .evaluate((element) => getComputedStyle(element).color);
  expect(colours.background).toBe(ink);
});

test("a long press then a drag selects, and a swatch saves a Highlight that survives a reload", async ({
  page,
}) => {
  await longPress(page, { line: 3, words: "brown", to: "jumps" });
  await swatch(selectionBar(page), "Green").click();
  await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(highlightBar(page)).toBeHidden();

  await page.reload();
  await expect(page.getByRole("contentinfo")).toContainText("Page 1 of 24");
  await tap(page, { line: 3, words: "fox" });
  await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
});

test("a tapped Highlight keeps Delete in the ink bar", async ({ page }) => {
  await dragOver(page, PASSAGE);
  await swatch(selectionBar(page), "Pink").click();
  await expect(highlightBar(page).getByRole("button", { name: "Delete" })).toBeVisible();
});

test("the note sheet: Save note waits for words, and Cancel keeps the Highlight", async ({
  page,
}) => {
  await openNoteSheet(page);

  const sheet = noteSheet(page);
  await expect(sheet.getByRole("heading", { name: "Note in the margin" })).toBeVisible();
  await expect(sheet.locator("blockquote")).toHaveText("quick brown fox");
  await expect(sheet).toContainText("Your note");
  await expect(noteField(page, "quick brown fox")).toBeFocused();
  await expect(sheet.getByRole("button", { name: "Save note" })).toBeDisabled();
  await noteField(page, "quick brown fox").fill("   ");
  await expect(sheet.getByRole("button", { name: "Save note" })).toBeDisabled();

  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toBeHidden();
  // The Note made a Yellow Highlight, which stays.
  await tap(page, PASSAGE);
  await expect(swatch(highlightBar(page), "Yellow")).toHaveAttribute("aria-pressed", "true");
});

test("saving a Note closes the sheet with a toast, and its marker opens it again", async ({
  page,
}) => {
  await openNoteSheet(page);
  await noteField(page, "quick brown fox").fill("Gossip as a law of nature.");
  await noteSheet(page).getByRole("button", { name: "Save note" }).click();

  await expect(noteSheet(page)).toBeHidden();
  await expect(page.getByText("Note saved to Notes")).toBeVisible();

  await noteMarker(page, "quick brown fox").click();
  await expect(noteSheet(page)).toContainText("Gossip as a law of nature.");
  await expect(noteSheet(page).getByRole("button", { name: "Edit note" })).toBeFocused();
});

for (const theme of THEMES) {
  test(`the popover and the note sheet have no serious accessibility issues in ${theme}`, async ({
    page,
  }) => {
    await pickTheme(page, theme);

    await dragOver(page, PASSAGE);
    await expect(selectionBar(page)).toBeVisible();
    await expectNoSeriousAxeIssues(page);

    await selectionBar(page).getByRole("button", { name: "Note", exact: true }).click();
    await expect(noteSheet(page)).toBeVisible();
    await noteField(page, "quick brown fox").fill("A thought.");
    await expectNoSeriousAxeIssues(page);

    await noteSheet(page).getByRole("button", { name: "Save note" }).click();
    await noteMarker(page, "quick brown fox").click();
    await expect(noteSheet(page).getByRole("button", { name: "Edit note" })).toBeFocused();
    await expectNoSeriousAxeIssues(page);
  });
}
