import { expect, test, type Locator, type Page } from "@playwright/test";
import { chooseFilesButton, isDesktop, notesLink } from "./app-layout";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  dragAcross,
  highlightBar,
  noteField,
  noteMarker,
  noteSheet,
  passageBox,
  selectionBar,
  swatch,
} from "./highlighting";
import { distance, dominant, fromHex, pixelsIn, type ViewportBox } from "./pixels";
import { skipIntro } from "./first-launch";

// The Phase 2 gate, "Annotate complete": on a real Book with the network off,
// a Highlight and its Note survive a reload, are found in Notes, export as
// Markdown, search jumps to a word, and finishing the Book features the Note.
// Once with the pointer, once with the keyboard alone.

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
const TITLE = "The Time Machine";
const AUTHOR = "H. G. Wells";
/**
 * Two passages on Chapter 1's first Screen, which opens on its heading, "I",
 * then "The Time Traveller (for so it will be convenient to speak of him) was
 * expounding a recondite matter to us." The pointer highlights a passage from
 * the middle of the paragraph, the keyboard the paragraph's first words.
 */
const POINTER_PASSAGE = "recondite matter";
const KEYBOARD_PASSAGE = "The Time Traveller";
/** Words found once in the Book, in Chapter 2. */
const SOUGHT = "pork butcher";

type Colour = "Yellow" | "Green" | "Pink";

const footer = (page: Page) => page.getByRole("contentinfo");
const bookCards = (page: Page) => page.getByRole("list", { name: "Books" }).getByRole("listitem");
const offlineBanner = (page: Page) => page.getByRole("status").filter({ hasText: "offline" });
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
  await skipIntro(page);
  await expect(page).toHaveURL("/welcome");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.context().setOffline(true);
  const reachedForNetwork: string[] = [];
  page.on("requestfailed", (request) => {
    if (/^https?:/.test(request.url())) reachedForNetwork.push(request.url());
  });
  // Starting the installed app again, offline.
  await page.goto("/library");
  // A phone raises the offline pop-up only for what needs the network.
  if (isDesktop(page)) {
    await expect(offlineBanner(page)).toBeVisible();
  } else {
    await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
    await expect(offlineBanner(page)).toHaveCount(0);
  }
  return reachedForNetwork;
}

/** Turn Screens forward until a passage is on the Screen showing; returns where it is. */
async function turnTo(page: Page, passage: string): Promise<ViewportBox> {
  // What the reader announces changes with every Screen, even within one Page.
  const announcement = page.getByRole("status").filter({ hasText: /^Page \d+ of/ });
  for (let turn = 0; turn < 30; turn++) {
    const box = await passageBox(page, passage);
    if (box) return box;
    const before = await announcement.textContent();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => announcement.textContent()).not.toBe(before);
  }
  throw new Error(`"${passage}" never came on screen`);
}

/** A reader theme colour, as the reader resolves it. */
async function readerColour(page: Page, token: string) {
  const value = await page
    .locator("[data-reader-theme]")
    .first()
    .evaluate((el, name) => getComputedStyle(el).getPropertyValue(name).trim(), token);
  return fromHex(value);
}

/**
 * How far the colour mostly drawn behind a passage on screen, its letters left
 * out, is from a Highlight colour's fill: under 3 when it is that fill.
 */
async function distanceFromFill(
  page: Page,
  { passage, colour }: { passage: string; colour: Colour },
) {
  const box = await passageBox(page, passage);
  if (!box) return Infinity;
  const ink = await readerColour(page, "--reader-ink");
  const fill = await readerColour(page, `--reader-hl-${colour.toLowerCase()}`);
  const pixels = await pixelsIn(page, box);
  return distance(dominant(pixels.filter((pixel) => distance(pixel, ink) > 60)), fill);
}

/** Run something that saves a file, and return the file's name and text. */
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
  const PASSAGE = POINTER_PASSAGE;
  const NOTE = "Recondite: hard to understand.";
  const reachedForNetwork = await goOfflineAfterOneVisit(page);

  // Import the Book and open it from its detail page.
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();
  await (await chooser).setFiles(TIME_MACHINE);
  await expect(page.getByText("1 of 1 book added")).toBeVisible();
  await page.getByRole("link", { name: "Go to library" }).click();
  await bookCards(page).filter({ hasText: TITLE }).getByRole("link").click();
  await page.getByRole("link", { name: "Start reading" }).click();
  await expect(footer(page)).toContainText(/Page 1 of \d+/);

  // Highlight a passage, then write a Note on it.
  await dragAcross(page, await turnTo(page, PASSAGE));
  await swatch(selectionBar(page), "Green").click();
  await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
  await highlightBar(page).getByRole("button", { name: "Note" }).click();
  await noteField(page, PASSAGE).fill(NOTE);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(noteSaved(page)).toBeVisible();
  // Below the margin columns' width, the sheet the Note was written in shows
  // it; on phones saving closes it (ReaderSelect).
  if (isDesktop(page)) {
    await expect(noteSheet(page)).toContainText(NOTE);
    await noteSheet(page).getByRole("button", { name: "Close note" }).click();
  }
  await expect(noteSheet(page)).toBeHidden();

  // Reload: the Highlight is drawn at its text, and its Note opens from its marker.
  await page.reload();
  await expect(footer(page)).toContainText("Page ");
  await expect
    .poll(() => distanceFromFill(page, { passage: PASSAGE, colour: "Green" }))
    .toBeLessThan(3);
  await noteMarker(page, PASSAGE).click();
  await expect(noteSheet(page)).toContainText(NOTE);
  await noteSheet(page).getByRole("button", { name: "Close note" }).click();

  // Find it in Notes.
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await notesLink(page).click();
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

  // Mark the Book Finished from its detail page, and see the Note featured.
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await bookCards(page).filter({ hasText: TITLE }).getByRole("link").click();
  await page.getByRole("button", { name: "Mark as finished" }).click();
  await expect(finishedHeading(page)).toBeFocused();
  await expect(featuredNote(page)).toContainText(NOTE);
  await expect(featuredNote(page).getByRole("blockquote")).toHaveText(PASSAGE);

  expect(reachedForNetwork).toEqual([]);
});

/**
 * Press Tab until a control has focus, as a keyboard user would to reach it,
 * then Enter to use it; fails if Tab never reaches it.
 */
async function tabToAndEnter(target: Locator) {
  const page = target.page();
  const focused = () => target.evaluate((el) => el === document.activeElement).catch(() => false);
  for (let tab = 0; tab < 80 && !(await focused()); tab++) await page.keyboard.press("Tab");
  await expect(target).toBeFocused();
  await page.keyboard.press("Enter");
}

test("keyboard only: highlight, write a Note, find, export, search and finish, offline", async ({
  page,
}) => {
  const PASSAGE = KEYBOARD_PASSAGE;
  const NOTE = "Chosen without a mouse.";
  const reachedForNetwork = await goOfflineAfterOneVisit(page);

  // Import the Book and open it from its detail page.
  const chooser = page.waitForEvent("filechooser");
  await tabToAndEnter(chooseFilesButton(page));
  await (await chooser).setFiles(TIME_MACHINE);
  await expect(page.getByText("1 of 1 book added")).toBeVisible();
  await tabToAndEnter(page.getByRole("link", { name: "Go to library" }));
  await tabToAndEnter(bookCards(page).filter({ hasText: TITLE }).getByRole("link"));
  await tabToAndEnter(page.getByRole("link", { name: "Start reading" }));
  await expect(footer(page)).toContainText(/Page 1 of \d+/);

  // Select the paragraph's first three words, highlight them, then write a Note on them.
  await turnTo(page, PASSAGE);
  // The first word on the Screen is the heading's "I": move the selection on a word.
  await page.keyboard.press("Shift+ArrowRight");
  await expect(swatch(selectionBar(page), "Yellow")).toBeFocused();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await tabToAndEnter(swatch(selectionBar(page), "Green"));
  await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
  await tabToAndEnter(highlightBar(page).getByRole("button", { name: "Note" }));
  await expect(noteField(page, PASSAGE)).toBeFocused();
  await page.keyboard.type(NOTE);
  await tabToAndEnter(page.getByRole("button", { name: "Save" }));
  await expect(noteSaved(page)).toBeVisible();
  if (isDesktop(page)) {
    await expect(noteSheet(page)).toContainText(NOTE);
    await page.keyboard.press("Escape");
  }
  await expect(noteSheet(page)).toBeHidden();

  // Reload: the Highlight is drawn at its text, and its Note opens from its marker.
  await page.reload();
  await expect(footer(page)).toContainText("Page ");
  await expect
    .poll(() => distanceFromFill(page, { passage: PASSAGE, colour: "Green" }))
    .toBeLessThan(3);
  await tabToAndEnter(noteMarker(page, PASSAGE));
  await expect(noteSheet(page)).toContainText(NOTE);
  await page.keyboard.press("Escape");
  await expect(noteSheet(page)).toBeHidden();

  // Find it in Notes.
  await tabToAndEnter(page.getByRole("link", { name: "Library", exact: true }));
  await expect(page).toHaveURL("/library");
  await tabToAndEnter(notesLink(page));
  await expect(notesItems(page)).toHaveCount(1);
  await expect(notesItems(page).getByRole("blockquote")).toHaveText(PASSAGE);
  await expect(notesItems(page)).toContainText(NOTE);

  // Export it, and check the file.
  const exported = await saveFile(page, () =>
    tabToAndEnter(page.getByRole("button", { name: "Export as Markdown" })),
  );
  expectExported(exported.text, { passage: PASSAGE, note: NOTE });

  // Back in the Book from Notes, search a word and jump to it.
  await tabToAndEnter(notesItems(page).getByRole("link", { name: "Open in book" }));
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await tabToAndEnter(page.getByRole("button", { name: "Search in book" }));
  await expect(searchField(page)).toBeFocused();
  // Typed as fast as keys can go: none may be lost.
  await page.keyboard.type(SOUGHT);
  await expect(searchField(page)).toHaveValue(SOUGHT);
  await expect(searchResults(page)).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect.poll(() => passageBox(page, SOUGHT)).not.toBeNull();

  // Mark the Book Finished from its detail page, and see the Note featured.
  await tabToAndEnter(page.getByRole("link", { name: "Library", exact: true }));
  await expect(page).toHaveURL("/library");
  await tabToAndEnter(bookCards(page).filter({ hasText: TITLE }).getByRole("link"));
  await tabToAndEnter(page.getByRole("button", { name: "Mark as finished" }));
  await expect(finishedHeading(page)).toBeFocused();
  await expect(featuredNote(page)).toContainText(NOTE);
  await expect(featuredNote(page).getByRole("blockquote")).toHaveText(PASSAGE);

  expect(reachedForNetwork).toEqual([]);
});
