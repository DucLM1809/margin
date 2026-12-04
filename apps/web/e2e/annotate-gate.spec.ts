import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { dragAcross, highlightBar, passageBox, selectionBar, swatch } from "./highlighting";
import { distance, dominant, fromHex, pixelsIn } from "./pixels";

// The Phase 2 gate, "Annotate complete": on a real Book with the network off,
// a Highlight and its Note survive a reload, are found in Notes, export as
// Markdown, search jumps to a word, and finishing the Book features the Note.
// Once with the pointer, once with the keyboard alone.

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
const TITLE = "The Time Machine";
const AUTHOR = "H. G. Wells";
/** Words from the first paragraph of Chapter 1. */
const PASSAGE = "recondite matter";
/** Words found once in the Book, in Chapter 2. */
const SOUGHT = "pork butcher";

const footer = (page: Page) => page.getByRole("contentinfo");
const books = (page: Page) => page.getByRole("list", { name: "Books" }).getByRole("listitem");
const offlineBanner = (page: Page) => page.getByRole("status").filter({ hasText: "offline" });
const noteField = (page: Page, passage: string) =>
  page.getByRole("textbox", { name: `Note on “${passage}”` });
const noteMarker = (page: Page, passage: string) =>
  page.getByRole("button", { name: `Note on “${passage}”` });
const noteSheet = (page: Page) => page.getByRole("dialog", { name: "Note" });
const noteSaved = (page: Page) =>
  page.getByRole("status").filter({ hasText: "Note saved to Notes" });
const notesItems = (page: Page) => page.getByRole("article");
const searchField = (page: Page) => page.getByRole("combobox", { name: /^Search in / });
const searchResults = (page: Page) => page.getByRole("option");
const featuredNote = (page: Page) => page.getByRole("region", { name: "Your featured note" });
const finishedHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: `The end. You finished ${TITLE}` });

/**
 * One online visit installs the app shell; then the network goes off. Returns
 * every request the app makes to the network from then on, which all fail.
 */
async function goOfflineAfterOneVisit(page: Page): Promise<string[]> {
  await page.goto("/");
  await expect(page).toHaveURL("/welcome");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.context().setOffline(true);
  const reachedForNetwork: string[] = [];
  page.on("requestfailed", (request) => {
    if (/^https?:/.test(request.url())) reachedForNetwork.push(request.url());
  });
  // Starting the installed app again, offline.
  await page.goto("/library");
  await expect(offlineBanner(page)).toBeVisible();
  return reachedForNetwork;
}

/** Turn Screens forward until a passage is on the Screen showing. */
async function turnTo(page: Page, passage: string) {
  for (let turn = 0; turn < 30; turn++) {
    if (await passageBox(page, passage)) return;
    // What the reader announces changes with every Screen, even within one Page.
    const announcement = page.getByRole("status").filter({ hasText: /^Page \d+ of/ });
    const before = await announcement.textContent();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => announcement.textContent()).not.toBe(before);
  }
  throw new Error(`"${passage}" never came on screen`);
}

/** The colour mostly drawn behind a passage on screen, its letters left out. */
async function fillBehind(page: Page, passage: string) {
  const box = await passageBox(page, passage);
  if (!box) return null;
  const reader = page.locator("[data-reader-theme]").first();
  const ink = fromHex(
    await reader.evaluate((el) => getComputedStyle(el).getPropertyValue("--reader-ink").trim()),
  );
  const pixels = await pixelsIn(page, box);
  return dominant(pixels.filter((pixel) => distance(pixel, ink) > 60));
}

/** How far the fill behind a passage is from a Highlight colour's (0 when it is that fill). */
async function distanceFromFill(
  page: Page,
  { passage, token }: { passage: string; token: string },
) {
  const fill = fromHex(
    await page
      .locator("[data-reader-theme]")
      .first()
      .evaluate((el, name) => getComputedStyle(el).getPropertyValue(name).trim(), token),
  );
  const behind = await fillBehind(page, passage);
  return behind ? distance(behind, fill) : Infinity;
}

/** Click a control that saves a file, or press Enter on it, and return the file's name and text. */
async function saveFile(page: Page, act: () => Promise<void>) {
  const downloading = page.waitForEvent("download");
  await act();
  const download = await downloading;
  return {
    filename: download.suggestedFilename(),
    text: await readFile(await download.path(), "utf8"),
  };
}

/** The exported Markdown holds the Book, its author, the passage, its Note, Page and colour. */
function expectExported(markdown: string, { passage, note }: { passage: string; note: string }) {
  expect(markdown).toContain(`# ${TITLE}\n\n*${AUTHOR}*\n`);
  const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  expect(markdown).toMatch(
    new RegExp(`> ${literal(passage)}\\n\\n${literal(note)}\\n\\nPage \\d+ · Green\\n`),
  );
}

test("with the pointer: highlight, write a Note, find, export, search and finish, offline", async ({
  page,
}) => {
  const NOTE = "Recondite: hard to understand.";
  const reachedForNetwork = await goOfflineAfterOneVisit(page);

  // Import the Book and open it from its page.
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();
  await (await chooser).setFiles(TIME_MACHINE);
  await expect(page.getByText("1 of 1 book added")).toBeVisible();
  await page.getByRole("link", { name: "Go to library" }).click();
  await books(page).filter({ hasText: TITLE }).getByRole("link").click();
  await page.getByRole("link", { name: "Start reading" }).click();
  await expect(footer(page)).toContainText(/Page 1 of \d+/);

  // Highlight a passage, then write a Note on it.
  await turnTo(page, PASSAGE);
  const box = await passageBox(page, PASSAGE);
  if (!box) throw new Error("No passage");
  await dragAcross(page, box);
  await swatch(selectionBar(page), "Green").click();
  await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
  await highlightBar(page).getByRole("button", { name: "Note" }).click();
  await noteField(page, PASSAGE).fill(NOTE);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(noteSaved(page)).toBeVisible();
  await page.keyboard.press("Escape");
  if (await noteSheet(page).isVisible()) {
    await noteSheet(page).getByRole("button", { name: "Close note" }).click();
  }

  // Reload: the Highlight is drawn at its text, and its Note opens from its marker.
  await page.reload();
  await expect(footer(page)).toContainText("Page ");
  await expect
    .poll(() => distanceFromFill(page, { passage: PASSAGE, token: "--reader-hl-green" }))
    .toBeLessThan(3);
  await noteMarker(page, PASSAGE).click();
  await expect(noteSheet(page)).toContainText(NOTE);
  await noteSheet(page).getByRole("button", { name: "Close note" }).click();

  // Find it in Notes.
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("link", { name: "Notes & highlights" }).click();
  await expect(page.getByText("1 highlight across 1 book")).toBeVisible();
  await expect(notesItems(page)).toHaveCount(1);
  await expect(notesItems(page).getByRole("blockquote")).toHaveText(PASSAGE);
  await expect(notesItems(page)).toContainText(NOTE);

  // Export it, and check the file.
  const exported = await saveFile(page, () =>
    page.getByRole("button", { name: "Export as Markdown" }).click(),
  );
  expect(exported.filename).toMatch(/^margin-notes-\d{4}-\d{2}-\d{2}\.md$/);
  expectExported(exported.text, { passage: PASSAGE, note: NOTE });
  await expect(page.getByText("Saved 1 highlight as a Markdown file")).toBeVisible();

  // Back in the Book from Notes, search a word and jump to it.
  await notesItems(page).getByRole("link", { name: "Open in book" }).click();
  await expect.poll(() => passageBox(page, PASSAGE)).not.toBeNull();
  await page.getByRole("button", { name: "Search in book" }).click();
  await searchField(page).fill(SOUGHT);
  await expect(searchResults(page)).toHaveCount(1);
  await searchResults(page).click();
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect.poll(() => passageBox(page, SOUGHT)).not.toBeNull();

  // Mark the Book Finished from its page, and see the Note featured.
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await books(page).filter({ hasText: TITLE }).getByRole("link").click();
  await page.getByRole("button", { name: "Mark as finished" }).click();
  await expect(finishedHeading(page)).toBeFocused();
  await expect(featuredNote(page)).toContainText(NOTE);
  await expect(featuredNote(page).getByRole("blockquote")).toHaveText(PASSAGE);

  expect(reachedForNetwork).toEqual([]);
});

/**
 * Press Tab until a control has focus, as a keyboard user would to reach it;
 * fails if it never does.
 */
async function tabTo(target: Locator) {
  const page = target.page();
  const focused = () => target.evaluate((el) => el === document.activeElement).catch(() => false);
  for (let press = 0; press < 80; press++) {
    if (await focused()) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

/** Tab to a control and press Enter on it. */
async function press(target: Locator) {
  await tabTo(target);
  await target.page().keyboard.press("Enter");
}

test("keyboard only: highlight, write a Note, find, export, search and finish, offline", async ({
  page,
}) => {
  const NOTE = "Chosen without a mouse.";
  const reachedForNetwork = await goOfflineAfterOneVisit(page);

  // Import the Book and open it from its page.
  const chooser = page.waitForEvent("filechooser");
  await press(page.getByRole("button", { name: "Choose files" }));
  await (await chooser).setFiles(TIME_MACHINE);
  await expect(page.getByText("1 of 1 book added")).toBeVisible();
  await press(page.getByRole("link", { name: "Go to library" }));
  await press(books(page).filter({ hasText: TITLE }).getByRole("link"));
  await press(page.getByRole("link", { name: "Start reading" }));
  await expect(footer(page)).toContainText(/Page 1 of \d+/);

  // Select the chapter's first three words, highlight them, then write a Note on them.
  await turnTo(page, PASSAGE);
  // The Screen opens on the chapter's heading, "I", then "The Time Traveller (for so …".
  await page.keyboard.press("Shift+ArrowRight");
  await expect(swatch(selectionBar(page), "Yellow")).toBeFocused();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await press(swatch(selectionBar(page), "Green"));
  await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
  await press(highlightBar(page).getByRole("button", { name: "Note" }));
  const passage = "The Time Traveller";
  await expect(noteField(page, passage)).toBeFocused();
  await page.keyboard.type(NOTE);
  await press(page.getByRole("button", { name: "Save" }));
  await expect(noteSaved(page)).toBeVisible();
  await page.keyboard.press("Escape");

  // Reload: the Note opens from its marker.
  await page.reload();
  await expect(footer(page)).toContainText("Page ");
  await press(noteMarker(page, passage));
  await expect(noteSheet(page)).toContainText(NOTE);
  await page.keyboard.press("Escape");
  await expect(noteSheet(page)).toBeHidden();

  // Find it in Notes.
  await press(page.getByRole("link", { name: "Library", exact: true }));
  await expect(page).toHaveURL("/library");
  await press(page.getByRole("link", { name: "Notes & highlights" }));
  await expect(notesItems(page)).toHaveCount(1);
  await expect(notesItems(page).getByRole("blockquote")).toHaveText(passage);
  await expect(notesItems(page)).toContainText(NOTE);

  // Export it, and check the file.
  const exported = await saveFile(page, () =>
    press(page.getByRole("button", { name: "Export as Markdown" })),
  );
  expectExported(exported.text, { passage, note: NOTE });

  // Back in the Book from Notes, search a word and jump to it.
  await press(notesItems(page).getByRole("link", { name: "Open in book" }));
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await press(page.getByRole("button", { name: "Search in book" }));
  await expect(searchField(page)).toBeFocused();
  // At a person's typing pace: the query goes through the address, a key at a time.
  await page.keyboard.type(SOUGHT, { delay: 50 });
  await expect(searchResults(page)).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect.poll(() => passageBox(page, SOUGHT)).not.toBeNull();

  // Mark the Book Finished from its page, and see the Note featured.
  await press(page.getByRole("link", { name: "Library", exact: true }));
  await expect(page).toHaveURL("/library");
  await press(books(page).filter({ hasText: TITLE }).getByRole("link"));
  await press(page.getByRole("button", { name: "Mark as finished" }));
  await expect(finishedHeading(page)).toBeFocused();
  await expect(featuredNote(page)).toContainText(NOTE);
  await expect(featuredNote(page).getByRole("blockquote")).toHaveText(passage);

  expect(reachedForNetwork).toEqual([]);
});
