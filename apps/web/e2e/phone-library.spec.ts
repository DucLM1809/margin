import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { isDesktop } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";

// The phone artboards Main, LibraryEmpty and Importing, and the Add books sheet, below 768 px.

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
const AWAKENING = path.join(FIXTURES, "kate-chopin_the-awakening.epub");
const NO_COVER = path.join(FIXTURES, "synthetic/no-cover.epub");
const DRM = path.join(FIXTURES, "synthetic/drm.epub");
const NOT_EPUB = path.join(FIXTURES, "synthetic/not-an-epub.txt");

const chooseEpubFiles = (page: Page) => page.getByRole("button", { name: "Choose EPUB files" });
const addBooks = (page: Page) => page.getByRole("button", { name: "Add books", exact: true });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Add books" });
const books = (page: Page) => page.getByRole("list", { name: "Books" });
const filters = (page: Page) => page.getByRole("group", { name: "Filter books" });
const search = (page: Page) => page.getByRole("searchbox", { name: "Search titles and authors" });
const queueRow = (page: Page, text: string) =>
  page.getByRole("table", { name: "Import queue" }).getByRole("row").filter({ hasText: text });

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Open the Add books sheet and wait for it to finish rising. */
async function openSheet(page: Page) {
  await addBooks(page).click();
  await expect(sheet(page)).toBeVisible();
  await sheet(page).evaluate((dialog) =>
    Promise.all(dialog.getAnimations().map((animation) => animation.finished)),
  );
}

/** Pick files with "Choose EPUB files", wherever it is on screen. */
async function chooseFiles(page: Page, files: string | string[]) {
  const chooser = page.waitForEvent("filechooser");
  await chooseEpubFiles(page).click();
  await (await chooser).setFiles(files);
}

/** From the empty library, import files and come back once all are added. */
async function importBooks(page: Page, files: string[]) {
  await page.goto("/library");
  await chooseFiles(page, files);
  const added = `${files.length} of ${files.length} ${files.length === 1 ? "book" : "books"} added`;
  await expect(page.getByRole("status").filter({ hasText: added })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("link", { name: "Go to library" }).click();
  await expect(page.getByRole("list", { name: "Books" }).getByRole("listitem")).toHaveCount(
    files.length,
  );
}

test.beforeEach(({ page }) => {
  test.skip(isDesktop(page), "The phone artboards");
});

test.describe("the Add books sheet", () => {
  test("opens from the header and offers Choose EPUB files, which imports as today", async ({
    page,
  }) => {
    await importBooks(page, [NO_COVER]);
    await expect(addBooks(page)).toHaveAttribute("aria-expanded", "false");

    await addBooks(page).click();

    await expect(sheet(page)).toBeVisible();
    await expect(addBooks(page)).toHaveAttribute("aria-expanded", "true");
    await expect(sheet(page).getByRole("heading", { name: "Add books" })).toBeVisible();
    await expect(chooseEpubFiles(page)).toBeFocused();
    // Folder import and OPDS stay hidden.
    await expect(sheet(page).getByText("Import a folder")).toHaveCount(0);
    await expect(sheet(page).getByText("Browse a catalog")).toHaveCount(0);
    await expectNoSeriousAxeIssues(page);

    await chooseFiles(page, TIME_MACHINE);

    await expect(page).toHaveURL(/\/import$/);
    await expect(page.getByRole("status")).toHaveText("1 of 1 book added");
  });
});

test.describe("the Add books sheet closes", () => {
  test.beforeEach(async ({ page }) => {
    await importBooks(page, [NO_COVER]);
  });

  test("on Escape and Close, handing focus back to Add books", async ({ page }) => {
    await addBooks(page).click();
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(addBooks(page)).toBeFocused();
    await expect(addBooks(page)).toHaveAttribute("aria-expanded", "false");

    await addBooks(page).click();
    await sheet(page).getByRole("button", { name: "Close add books" }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(addBooks(page)).toBeFocused();
  });

  test("on a tap on the scrim, but not on the sheet", async ({ page }) => {
    await openSheet(page);
    const box = await sheet(page).boundingBox();
    if (!box) throw new Error("No sheet");
    // On the sheet's own heading it stays.
    await page.mouse.click(box.x + box.width / 2, box.y + 40);
    await expect(sheet(page)).toBeVisible();

    await page.mouse.click(box.x + box.width / 2, box.y / 2);

    await expect(sheet(page)).toHaveCount(0);
    await expect(addBooks(page)).toBeFocused();
  });

  test("when pulled down by its handle, and settles back from a short pull", async ({ page }) => {
    await openSheet(page);
    const top = (await sheet(page).boundingBox())?.y ?? 0;
    const heading = sheet(page).getByRole("heading", { name: "Add books" });
    const box = await heading.boundingBox();
    if (!box) throw new Error("No heading");
    // Playwright's touchscreen only taps, so the pull's pointer events are sent to the heading.
    const pull = async (distance: number) => {
      const touch = { pointerType: "touch", pointerId: 7, isPrimary: true, bubbles: true };
      const x = box.x + 10;
      const y = box.y + box.height / 2;
      await heading.dispatchEvent("pointerdown", { ...touch, clientX: x, clientY: y });
      await heading.dispatchEvent("pointermove", {
        ...touch,
        clientX: x,
        clientY: y + distance / 2,
      });
      await heading.dispatchEvent("pointermove", { ...touch, clientX: x, clientY: y + distance });
      await heading.dispatchEvent("pointerup", { ...touch, clientX: x, clientY: y + distance });
    };

    await pull(30);
    await expect(sheet(page)).toBeVisible();
    await expect.poll(async () => (await sheet(page).boundingBox())?.y).toBeCloseTo(top, 0);

    await pull(160);

    await expect(sheet(page)).toHaveCount(0);
    await expect(addBooks(page)).toBeFocused();
  });

  test("keeps Tab inside it while open", async ({ page }) => {
    await addBooks(page).click();
    await expect(chooseEpubFiles(page)).toBeFocused();
    for (let step = 0; step < 4; step++) {
      await page.keyboard.press("Tab");
      expect(await sheet(page).evaluate((dialog) => dialog.contains(document.activeElement))).toBe(
        true,
      );
    }
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    expect(await sheet(page).evaluate((dialog) => dialog.contains(document.activeElement))).toBe(
      true,
    );
  });

  test("rises with an animation, or without one under reduced motion", async ({ page }) => {
    const animation = () =>
      sheet(page).evaluate((dialog) => getComputedStyle(dialog).animationName);
    await addBooks(page).click();
    expect(await animation()).toBe("sheet-up");
    await page.keyboard.press("Escape");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await addBooks(page).click();
    expect(await animation()).toBe("none");
  });
});

test("the library: title, summary, search, the Continue reading card, chips and a three-column grid", async ({
  page,
}) => {
  await importBooks(page, [TIME_MACHINE, AWAKENING, NO_COVER]);
  // Open one and turn a Screen, so it shows as Continue reading.
  await books(page)
    .getByRole("listitem")
    .filter({ hasText: "The Awakening" })
    .getByRole("link")
    .click();
  await page.getByRole("link", { name: /^(Start reading|Continue reading)$/ }).click();
  const footer = page.getByRole("contentinfo");
  await expect(footer).toContainText("Page ");
  const before = (await footer.textContent()) ?? "";
  await expect(async () => {
    await page.keyboard.press("ArrowRight");
    await expect(footer).not.toHaveText(before, { timeout: 1_000 });
  }).toPass();
  await page.goto("/library");

  await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
  await expect(page.getByText("3 books, 1 in progress")).toBeVisible();
  await expect(addBooks(page)).toBeVisible();
  const card = page.getByRole("region", { name: "Continue reading" });
  await expect(card).toContainText("The Awakening");
  await expect(card.getByRole("progressbar")).toBeVisible();
  await expect(card.getByRole("link", { name: "Resume" })).toBeVisible();

  // Search under the title, the chips under the card, all in one row, then the grid.
  const order = [search(page), card, filters(page), books(page)];
  const boxes = await Promise.all(order.map(async (part) => part.boundingBox()));
  for (let index = 1; index < boxes.length; index++) {
    const above = boxes[index - 1];
    const below = boxes[index];
    expect(above, `part ${index - 1} on screen`).not.toBeNull();
    expect(below, `part ${index} on screen`).not.toBeNull();
    expect(
      (above?.y ?? 0) + (above?.height ?? 0),
      `part ${index - 1} above part ${index}`,
    ).toBeLessThanOrEqual(below?.y ?? 0);
  }
  const chipTops = await filters(page)
    .getByRole("button")
    .evaluateAll((chips) => chips.map((chip) => chip.getBoundingClientRect().top));
  expect(new Set(chipTops).size).toBe(1);
  const cardTops = await books(page)
    .getByRole("listitem")
    .evaluateAll((cards) => cards.map((item) => Math.round(item.getBoundingClientRect().top)));
  expect(new Set(cardTops).size).toBe(1);
  await expectNoSidewaysScroll(page);
  await expectNoSeriousAxeIssues(page);

  // Hearts, chips and search as on desktop.
  await books(page)
    .getByRole("listitem")
    .filter({ hasText: "The Time Machine" })
    .getByRole("button", { name: "Add The Time Machine to favorites" })
    .click();
  await filters(page)
    .getByRole("button", { name: /^Favorites/ })
    .click();
  await expect(books(page).getByRole("heading")).toHaveText(["The Time Machine"]);
  await filters(page).getByRole("button", { name: /^All/ }).click();
  await search(page).fill("awak");
  await expect(books(page).getByRole("heading")).toHaveText(["The Awakening"]);

  await card.getByRole("link", { name: "Resume" }).click();
  await expect(page).toHaveURL(/\/read\//);
});

test("the empty library offers Choose EPUB files under Add books", async ({ page }) => {
  await page.goto("/library");

  await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
  await expect(page.getByText("No books yet")).toBeVisible();
  const add = page.getByRole("region", { name: "Add books" });
  await expect(add.getByRole("button", { name: "Choose EPUB files" })).toBeVisible();
  await expect(add).toContainText("Books stay on this device.");
  await expect(add.getByText("Import a folder")).toHaveCount(0);
  await expect(add.getByText("Browse a catalog")).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  await expectNoSeriousAxeIssues(page);

  await chooseFiles(page, NOT_EPUB);
  await expect(page.getByRole("alert")).toHaveText(
    "not-an-epub.txt isn’t an EPUB, so Margin left it out.",
  );
  await expect(page).toHaveURL(/\/library$/);
  await expectNoSeriousAxeIssues(page);
});

test("Adding books: each file's state and the summary, the way back, and Go to library at the bottom", async ({
  page,
}) => {
  await page.goto("/library");
  // A slow Device, so the files are still waiting and being read when checked.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 8 });

  await chooseFiles(page, [NO_COVER, DRM, AWAKENING, TIME_MACHINE]);

  await expect(page.getByRole("heading", { level: 1, name: "Adding books" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(/^\d of 4 books added$/);
  await expect(queueRow(page, "kate-chopin_the-awakening.epub")).toContainText(
    /Reading chapters, \d+%/,
  );
  await expect(queueRow(page, "h-g-wells_the-time-machine.epub")).toContainText("Waiting its turn");
  await expect(queueRow(page, "A Book Without a Cover")).toContainText("Added to your library");
  await expect(queueRow(page, "drm.epub")).toContainText("Locked with DRM");
  // No tab bar: Go to library sits at the bottom of the window in its place.
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  const toLibrary = await page.getByRole("link", { name: "Go to library" }).boundingBox();
  expect(Math.round((toLibrary?.y ?? 0) + (toLibrary?.height ?? 0))).toBeGreaterThan(
    (page.viewportSize()?.height ?? 0) - 60,
  );
  await expectNoSidewaysScroll(page);
  await expectNoSeriousAxeIssues(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });

  await queueRow(page, "drm.epub").getByRole("button", { name: "Remove from list" }).click();
  await expect(queueRow(page, "drm.epub")).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("3 of 3 books added", { timeout: 30_000 });

  await page.getByRole("link", { name: "Back to library" }).click();
  await expect(page).toHaveURL("/library");
});
