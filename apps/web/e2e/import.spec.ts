import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { expectNoSeriousAxeIssues } from "./axe";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
const AWAKENING = path.join(FIXTURES, "kate-chopin_the-awakening.epub");
const CONRAD = path.join(FIXTURES, "joseph-conrad_short-fiction.epub");
const NO_COVER = path.join(FIXTURES, "synthetic/no-cover.epub");
const RENAMED_COPY = path.join(FIXTURES, "synthetic/no-cover-renamed-copy.epub");
const DRM = path.join(FIXTURES, "synthetic/drm.epub");
const DAMAGED = path.join(FIXTURES, "synthetic/damaged.epub");
const FIXED_LAYOUT = path.join(FIXTURES, "synthetic/fixed-layout.epub");
const NOT_EPUB = path.join(FIXTURES, "synthetic/not-an-epub.txt");

/** Pick files through the "Choose files" button on screen. */
async function chooseFiles(page: Page, files: string | string[]) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();
  await (await chooser).setFiles(files);
}

/** Pick a file, then go back to the library once it is added. */
async function chooseFile(page: Page, file: string) {
  await chooseFiles(page, file);
  await expect(queueRow(page, path.basename(file))).toContainText("Added to your library");
  await page.getByRole("link", { name: "Go to your library" }).click();
}

/** Drop files from disk on an element, as a file manager would. */
async function dropFiles({ target, files }: { target: Locator; files: string[] }) {
  const payload = files.map((file) => ({
    name: path.basename(file),
    base64: readFileSync(file).toString("base64"),
  }));
  const dataTransfer = await target.page().evaluateHandle((dropped) => {
    const transfer = new DataTransfer();
    for (const { name, base64 } of dropped) {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      transfer.items.add(new File([bytes], name));
    }
    return transfer;
  }, payload);
  await target.dispatchEvent("dragenter", { dataTransfer });
  await target.dispatchEvent("dragover", { dataTransfer });
  await target.dispatchEvent("drop", { dataTransfer });
}

function queueRow(page: Page, file: string) {
  return page
    .getByRole("list", { name: "Import queue" })
    .getByRole("listitem")
    .filter({ hasText: file });
}

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

function bookCard(page: Page, title: string) {
  return page.getByRole("list", { name: "Books" }).getByRole("listitem").filter({ hasText: title });
}

test("Choose files opens a picker for several .epub files", async ({ page }) => {
  await page.goto("/library");

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();

  const fileChooser = await chooser;
  expect(fileChooser.isMultiple()).toBe(true);
  expect(await fileChooser.element().getAttribute("accept")).toBe(".epub,application/epub+zip");
});

test("an imported Book appears on the shelf with its cover, title, author and New", async ({
  page,
}) => {
  await page.goto("/library");

  await chooseFile(page, TIME_MACHINE);

  const card = bookCard(page, "The Time Machine");
  await expect(card).toBeVisible();
  await expect(card).toContainText("H. G. Wells");
  await expect(card).toContainText("New");
  const cover = card.locator("img");
  await expect(cover).toBeVisible();
  await expect
    .poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.getByText("No books yet")).toBeHidden();
  await expectNoSeriousAxeIssues(page);
  await expectNoSidewaysScroll(page);
});

test("a Book without a cover image gets a Generated cover with its title", async ({ page }) => {
  await page.goto("/library");

  await chooseFile(page, NO_COVER);

  const card = bookCard(page, "A Book Without a Cover");
  await expect(card).toBeVisible();
  await expect(card.locator("img")).toHaveCount(0);
  // Hand-lettered on the cover, and again as the card's title.
  await expect(card.getByText("A Book Without a Cover", { exact: true })).toHaveCount(2);
  await expectNoSeriousAxeIssues(page);
});

test("an imported Book is still on the shelf after a reload", async ({ page }) => {
  await page.goto("/library");
  await chooseFile(page, TIME_MACHINE);
  await expect(bookCard(page, "The Time Machine")).toBeVisible();

  await page.reload();

  await expect(bookCard(page, "The Time Machine")).toBeVisible();
  await expect(bookCard(page, "The Time Machine").locator("img")).toBeVisible();
});

test("a batch imports one file at a time, failing bad files clearly without stopping the rest", async ({
  page,
}) => {
  await page.goto("/library");

  await chooseFiles(page, [TIME_MACHINE, DRM, DAMAGED, NO_COVER, FIXED_LAYOUT, RENAMED_COPY]);

  await expect(page).toHaveURL(/\/import$/);
  await expect(page.getByRole("status")).toHaveText("2 of 6 books added");
  await expect(queueRow(page, "h-g-wells_the-time-machine.epub")).toContainText(
    "Added to your library",
  );
  await expect(queueRow(page, "drm.epub")).toContainText(
    "Locked with DRM, so Margin can’t open it",
  );
  await expect(queueRow(page, "damaged.epub")).toContainText("The file is damaged");
  await expect(queueRow(page, "no-cover.epub")).toContainText("Added to your library");
  await expect(queueRow(page, "fixed-layout.epub")).toContainText("A fixed-layout EPUB");
  await expect(queueRow(page, "no-cover-renamed-copy.epub")).toContainText(
    "Already in your library",
  );
  // Only failed rows can be removed.
  await expect(page.getByRole("button", { name: "Remove from list" })).toHaveCount(4);
  await expectNoSeriousAxeIssues(page);
  await expectNoSidewaysScroll(page);

  await queueRow(page, "drm.epub").getByRole("button", { name: "Remove from list" }).click();

  await expect(queueRow(page, "drm.epub")).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("2 of 5 books added");
  await page.getByRole("link", { name: "Go to your library" }).click();
  await expect(page.getByRole("list", { name: "Books" }).getByRole("listitem")).toHaveCount(2);
});

test("a file waits its turn, then shows how far through its chapters it is", async ({ page }) => {
  await page.goto("/library");
  // A slow Device, so each state is on screen long enough to see.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 8 });

  await chooseFiles(page, [CONRAD, TIME_MACHINE]);

  await expect(queueRow(page, "joseph-conrad_short-fiction.epub")).toContainText(
    /Reading chapters, \d+%/,
  );
  await expect(queueRow(page, "h-g-wells_the-time-machine.epub")).toContainText("Waiting its turn");
  await expect(page.getByRole("status")).toHaveText("2 of 2 books added", { timeout: 30_000 });
});

test("leaving the import queue doesn't stop it, and Books join the library as each finishes", async ({
  page,
}) => {
  await page.goto("/library");
  await chooseFiles(page, [CONRAD, AWAKENING, NO_COVER]);
  await expect(page).toHaveURL(/\/import$/);

  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Library" })
    .click();

  const books = page.getByRole("list", { name: "Books" }).getByRole("listitem");
  await expect(books).toHaveCount(3, { timeout: 30_000 });
  await expect(bookCard(page, "A Book Without a Cover")).toBeVisible();
});

test("dropping files anywhere on the empty shelf imports the EPUBs and leaves out the rest", async ({
  page,
}) => {
  await page.goto("/library");
  const dropZone = page.getByRole("region", { name: "Drop .epub files here" });

  await dropFiles({ target: dropZone.getByRole("heading"), files: [NO_COVER, NOT_EPUB] });

  await expect(page).toHaveURL(/\/import$/);
  await expect(page.getByRole("alert")).toHaveText(
    "not-an-epub.txt isn’t an EPUB, so Margin left it out.",
  );
  await expect(queueRow(page, "no-cover.epub")).toContainText("Added to your library");
  await expect(queueRow(page, "not-an-epub.txt")).toHaveCount(0);
});

test("dropping only files that aren't EPUBs says so and imports nothing", async ({ page }) => {
  await page.goto("/library");
  const dropZone = page.getByRole("region", { name: "Drop .epub files here" });

  await dropFiles({ target: dropZone, files: [NOT_EPUB] });

  await expect(page.getByRole("alert")).toHaveText(
    "not-an-epub.txt isn’t an EPUB, so Margin left it out.",
  );
  await expect(page).toHaveURL(/\/library$/);
});

const addBooks = (page: Page) => page.getByRole("button", { name: "Add books" });
const dropPanel = (page: Page) => page.getByRole("region", { name: "Drop .epub files here" });

test("Add books opens a drop panel under the header; its toggle and Escape close it", async ({
  page,
}) => {
  await page.goto("/library");
  await chooseFile(page, NO_COVER);
  await expect(addBooks(page)).toHaveAttribute("aria-expanded", "false");
  await expect(dropPanel(page)).toHaveCount(0);
  await expectNoSeriousAxeIssues(page);

  await addBooks(page).click();

  await expect(addBooks(page)).toHaveAttribute("aria-expanded", "true");
  await expect(dropPanel(page)).toBeVisible();
  await expect(dropPanel(page).getByRole("button", { name: "Choose files" })).toBeVisible();
  // A panel in the page, not a sheet over it.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expectNoSeriousAxeIssues(page);
  await expectNoSidewaysScroll(page);

  await addBooks(page).click();
  await expect(dropPanel(page)).toHaveCount(0);
  await expect(addBooks(page)).toHaveAttribute("aria-expanded", "false");
  await expect(addBooks(page)).toBeFocused();

  // Escape straight after opening, with focus still on the toggle.
  await addBooks(page).click();
  await page.keyboard.press("Escape");
  await expect(dropPanel(page)).toHaveCount(0);
  await expect(addBooks(page)).toBeFocused();

  // And from inside the panel.
  await addBooks(page).click();
  await page.keyboard.press("Tab");
  await expect(dropPanel(page).getByRole("button", { name: "Choose files" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dropPanel(page)).toHaveCount(0);
  await expect(addBooks(page)).toBeFocused();
});

test("files chosen in the Add books panel go to the import queue", async ({ page }) => {
  await page.goto("/library");
  await chooseFile(page, NO_COVER);
  await addBooks(page).click();

  await chooseFiles(page, TIME_MACHINE);

  await expect(page).toHaveURL(/\/import$/);
  await expect(queueRow(page, "h-g-wells_the-time-machine.epub")).toContainText(
    "Added to your library",
  );
});

test("files dropped on the Add books panel import the EPUBs and leave out the rest", async ({
  page,
}) => {
  await page.goto("/library");
  await chooseFile(page, NO_COVER);
  await addBooks(page).click();

  await dropFiles({ target: dropPanel(page), files: [NOT_EPUB] });
  await expect(dropPanel(page).getByRole("alert")).toHaveText(
    "not-an-epub.txt isn’t an EPUB, so Margin left it out.",
  );
  await expect(page).toHaveURL(/\/library$/);

  await dropFiles({ target: dropPanel(page), files: [TIME_MACHINE, NOT_EPUB] });

  await expect(page).toHaveURL(/\/import$/);
  await expect(page.getByRole("alert")).toHaveText(
    "not-an-epub.txt isn’t an EPUB, so Margin left it out.",
  );
  await expect(queueRow(page, "h-g-wells_the-time-machine.epub")).toContainText(
    "Added to your library",
  );
});
