import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vercel from "../vercel.json" with { type: "json" };
import { chooseFilesButton, isDesktop } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import { mainAction } from "./book-detail-page";
import { serveDeployedSite } from "./deploys";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
const AWAKENING = path.join(FIXTURES, "kate-chopin_the-awakening.epub");
const CONRAD = path.join(FIXTURES, "joseph-conrad_short-fiction.epub");
const NO_COVER = path.join(FIXTURES, "synthetic/no-cover.epub");
const RENAMED_COPY = path.join(FIXTURES, "synthetic/no-cover-renamed-copy.epub");
const DRM = path.join(FIXTURES, "synthetic/drm.epub");
const DAMAGED = path.join(FIXTURES, "synthetic/damaged.epub");
const FIXED_LAYOUT = path.join(FIXTURES, "synthetic/fixed-layout.epub");
const PDFS = path.resolve(import.meta.dirname, "../../../fixtures/pdf");
const TEXT_PDF = path.join(PDFS, "text-with-outline.pdf");
const TEXT_PDF_TITLE = "Frankenstein: Letters and Two Chapters";
const UNTITLED_PDF = path.join(PDFS, "text-without-outline.pdf");
const PARTLY_SCANNED_PDF = path.join(PDFS, "partly-scanned.pdf");
const MOSTLY_SCANNED_PDF = path.join(PDFS, "mostly-scanned.pdf");
const LOCKED_PDF = path.join(PDFS, "locked.pdf");
const SCRIPTED_PDF = path.join(PDFS, "synthetic/scripted.pdf");
const NOT_EPUB = path.join(FIXTURES, "synthetic/not-an-epub.txt");

/** Pick files through the "Choose files" button on screen. */
async function chooseFiles(page: Page, files: string | string[]) {
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();
  await (await chooser).setFiles(files);
}

const reloadMargin = (page: Page) => page.getByRole("button", { name: "Reload Margin" });

/** Pick a file, then go back to the library once it is added. */
async function chooseFile(page: Page, file: string) {
  await chooseFiles(page, file);
  await expect(page.getByRole("status")).toHaveText("1 of 1 book added");
  await page.getByRole("link", { name: "Go to library" }).click();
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

/**
 * Where the empty library takes dropped files: the desktop artboards' drop
 * zone, or on a phone (LibraryEmpty) its Add books options, by their button.
 */
function emptyShelfDropTarget(page: Page) {
  return isDesktop(page)
    ? page.getByRole("region", { name: "Drop EPUB or PDF files here" })
    : page.getByRole("button", { name: "Choose EPUB or PDF files" });
}

/** A file's row in the import queue, by its file name, or its Book's title once added. */
function queueRow(page: Page, fileOrTitle: string) {
  return page
    .getByRole("table", { name: "Import queue" })
    .getByRole("row")
    .filter({ hasText: fileOrTitle });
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

test("Choose files opens a picker for several EPUB and PDF files", async ({ page }) => {
  await page.goto("/library");

  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();

  const fileChooser = await chooser;
  expect(fileChooser.isMultiple()).toBe(true);
  expect(await fileChooser.element().getAttribute("accept")).toBe(
    ".epub,application/epub+zip,.pdf,application/pdf",
  );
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
  await expect(queueRow(page, "The Time Machine")).toContainText("Added to your library");
  await expect(queueRow(page, "drm.epub")).toContainText(
    "Locked with DRM, so Margin can’t open it",
  );
  await expect(queueRow(page, "damaged.epub")).toContainText("The file is damaged");
  await expect(queueRow(page, "A Book Without a Cover")).toContainText("Added to your library");
  await expect(queueRow(page, "fixed-layout.epub")).toContainText("A fixed-layout EPUB");
  await expect(queueRow(page, "no-cover-renamed-copy.epub")).toContainText(
    "Already in your library",
  );
  // Only failed rows can be removed, and only added rows opened.
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(4);
  await expect(page.getByRole("link", { name: "Open" })).toHaveCount(2);
  await expectNoSeriousAxeIssues(page);
  await expectNoSidewaysScroll(page);

  await queueRow(page, "drm.epub").getByRole("button", { name: "Remove" }).click();

  await expect(queueRow(page, "drm.epub")).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("2 of 5 books added");
  // Focus moves on to the next row's action.
  await expect(
    queueRow(page, "damaged.epub").getByRole("button", { name: "Remove" }),
  ).toBeFocused();

  // The last row's Remove hands focus back to the row before it.
  await queueRow(page, "no-cover-renamed-copy.epub")
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(queueRow(page, "no-cover-renamed-copy.epub")).toHaveCount(0);
  await expect(
    queueRow(page, "fixed-layout.epub").getByRole("button", { name: "Remove" }),
  ).toBeFocused();

  await page.getByRole("link", { name: "Go to library" }).click();
  await expect(page.getByRole("list", { name: "Books" }).getByRole("listitem")).toHaveCount(2);
});

test("the Adding books header holds the title, summary and Go to library from the first file on", async ({
  page,
}) => {
  await page.goto("/library");
  // A slow Device, so the files are still waiting and being read when checked.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 8 });

  await chooseFiles(page, [NO_COVER, DRM, CONRAD, TIME_MACHINE]);

  await expect(page.getByRole("heading", { level: 1, name: "Adding books" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(/^\d of 4 books added$/);
  await expect(page.getByRole("link", { name: "Go to library" })).toBeVisible();
  const queue = page.getByRole("table", { name: "Import queue" });
  for (const header of ["Cover", "Book", "Status", "Action"]) {
    await expect(queue.getByRole("columnheader", { name: header })).toHaveCount(1);
  }

  // Waiting, reading, added and failed rows all on screen at once.
  const reading = queueRow(page, "joseph-conrad_short-fiction.epub");
  await expect(reading).toContainText(/Reading the file, \d+%/);
  await expect(reading.getByRole("progressbar")).toBeVisible();
  await expect(queueRow(page, "h-g-wells_the-time-machine.epub")).toContainText("Waiting its turn");
  await expect(queueRow(page, "A Book Without a Cover")).toContainText("Added to your library");
  await expect(queueRow(page, "drm.epub")).toContainText("Locked with DRM");
  await expect(
    page.getByText("You can leave this screen. Books keep arriving in your library."),
  ).toBeVisible();
  await expectNoSeriousAxeIssues(page);
  // Still waiting and still being read, so both were there for the scan.
  await expect(reading).toContainText(/Reading the file, \d+%/);
  await expect(queueRow(page, "h-g-wells_the-time-machine.epub")).toContainText("Waiting its turn");
  await expectNoSidewaysScroll(page);
});

test("an added row shows the Book's cover, title and author, and Open opens the reader", async ({
  page,
}) => {
  await page.goto("/library");

  await chooseFiles(page, TIME_MACHINE);

  const row = queueRow(page, "The Time Machine");
  await expect(row).toContainText("Added to your library");
  await expect(row).toContainText("H. G. Wells");
  // The Book, not the file it came from.
  await expect(row).not.toContainText("h-g-wells_the-time-machine.epub");
  const cover = row.locator("img");
  await expect(cover).toBeVisible();
  await expect
    .poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  await row.getByRole("link", { name: "Open" }).click();

  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(page.getByRole("contentinfo")).toContainText("Page ");
});

test("dropping more files on the Adding books screen queues the EPUBs and leaves out the rest", async ({
  page,
}) => {
  await page.goto("/library");
  await chooseFiles(page, NO_COVER);
  await expect(page.getByRole("status")).toHaveText("1 of 1 book added");
  // No separate drop panel: the whole screen takes the files.
  await expect(page.getByRole("region", { name: "Drop EPUB or PDF files here" })).toHaveCount(0);

  await dropFiles({
    target: page.getByRole("heading", { name: "Adding books" }),
    files: [TIME_MACHINE, NOT_EPUB],
  });

  await expect(page).toHaveURL(/\/import$/);
  await expect(page.getByRole("alert")).toHaveText(
    "not-an-epub.txt isn’t an EPUB or PDF, so Margin left it out.",
  );
  await expect(queueRow(page, "The Time Machine")).toContainText("Added to your library");
  await expect(queueRow(page, "not-an-epub.txt")).toHaveCount(0);

  await dropFiles({ target: page.locator("main"), files: [NOT_EPUB] });
  await expect(page.getByRole("alert")).toHaveText(
    "not-an-epub.txt isn’t an EPUB or PDF, so Margin left it out.",
  );
});

test("a file waits its turn, then shows how far through its chapters it is", async ({ page }) => {
  await page.goto("/library");
  // A slow Device, so each state is on screen long enough to see.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 8 });

  await chooseFiles(page, [CONRAD, TIME_MACHINE]);

  await expect(queueRow(page, "joseph-conrad_short-fiction.epub")).toContainText(
    /Reading the file, \d+%/,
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

  // The sidebar's Library, or on a phone (no tab bar here) the back link.
  await (
    isDesktop(page)
      ? page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Library" })
      : page.getByRole("link", { name: "Back to library" })
  ).click();

  const books = page.getByRole("list", { name: "Books" }).getByRole("listitem");
  await expect(books).toHaveCount(3, { timeout: 30_000 });
  await expect(bookCard(page, "A Book Without a Cover")).toBeVisible();
});

test("dropping files anywhere on the empty shelf imports the EPUBs and leaves out the rest", async ({
  page,
}) => {
  await page.goto("/library");
  const dropZone = emptyShelfDropTarget(page);
  const inside = isDesktop(page) ? dropZone.getByRole("heading") : dropZone;

  await dropFiles({ target: inside, files: [NO_COVER, NOT_EPUB] });

  await expect(page).toHaveURL(/\/import$/);
  await expect(page.getByRole("alert")).toHaveText(
    "not-an-epub.txt isn’t an EPUB or PDF, so Margin left it out.",
  );
  await expect(queueRow(page, "A Book Without a Cover")).toContainText("Added to your library");
  await expect(queueRow(page, "not-an-epub.txt")).toHaveCount(0);
});

test("dropping only files that aren't EPUBs says so and imports nothing", async ({ page }) => {
  await page.goto("/library");

  await dropFiles({ target: emptyShelfDropTarget(page), files: [NOT_EPUB] });

  await expect(page.getByRole("alert")).toHaveText(
    "not-an-epub.txt isn’t an EPUB or PDF, so Margin left it out.",
  );
  await expect(page).toHaveURL(/\/library$/);
});

const addBooks = (page: Page) => page.getByRole("button", { name: "Add books", exact: true });
const dropPanel = (page: Page) => page.getByRole("region", { name: "Drop EPUB or PDF files here" });

// The desktop artboards' Add books panel; on a phone it is a sheet (phone-library.spec.ts).
test(
  "Add books opens a drop panel under the header; its toggle and Escape close it",
  { tag: "@desktop" },
  async ({ page }) => {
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
  },
);

test("files chosen in the Add books panel go to the import queue", async ({ page }) => {
  await page.goto("/library");
  await chooseFile(page, NO_COVER);
  await addBooks(page).click();

  await chooseFiles(page, TIME_MACHINE);

  await expect(page).toHaveURL(/\/import$/);
  await expect(queueRow(page, "The Time Machine")).toContainText("Added to your library");
});

// The desktop artboards' Add books panel; on a phone it is a sheet (phone-library.spec.ts).
test(
  "files dropped on the Add books panel import the EPUBs and leave out the rest",
  { tag: "@desktop" },
  async ({ page }) => {
    await page.goto("/library");
    await chooseFile(page, NO_COVER);
    await addBooks(page).click();

    await dropFiles({ target: dropPanel(page), files: [NOT_EPUB] });
    await expect(dropPanel(page).getByRole("alert")).toHaveText(
      "not-an-epub.txt isn’t an EPUB or PDF, so Margin left it out.",
    );
    await expect(page).toHaveURL(/\/library$/);

    await dropFiles({ target: dropPanel(page), files: [TIME_MACHINE, NOT_EPUB] });

    await expect(page).toHaveURL(/\/import$/);
    await expect(page.getByRole("alert")).toHaveText(
      "not-an-epub.txt isn’t an EPUB or PDF, so Margin left it out.",
    );
    await expect(queueRow(page, "The Time Machine")).toContainText("Added to your library");
  },
);

test("PDFs join the same queue as EPUBs, each failure saying why", async ({ page }) => {
  await page.goto("/library");

  await chooseFiles(page, [
    TEXT_PDF,
    MOSTLY_SCANNED_PDF,
    NO_COVER,
    LOCKED_PDF,
    PARTLY_SCANNED_PDF,
    TEXT_PDF,
  ]);

  await expect(page.getByRole("status")).toHaveText("3 of 6 books added");
  const added = queueRow(page, TEXT_PDF_TITLE);
  await expect(added).toContainText("Added to your library");
  await expect(added).toContainText("Mary Shelley");
  await expect
    .poll(() => added.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(queueRow(page, "A Book Without a Cover")).toContainText("Added to your library");
  await expect(queueRow(page, "Partly Scanned")).toContainText("Added to your library");
  await expect(queueRow(page, "mostly-scanned.pdf")).toContainText(
    "A scanned PDF: most of its pages are pictures, with no text to search or highlight",
  );
  await expect(queueRow(page, "locked.pdf")).toContainText("This PDF is locked");
  await expect(queueRow(page, "text-with-outline.pdf")).toContainText("Already in your library");
  await expectNoSeriousAxeIssues(page);
  await expectNoSidewaysScroll(page);
});

test("a damaged PDF and a file that is neither kind each say so", async ({ page }) => {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();

  await (
    await chooser
  ).setFiles([
    {
      name: "broken.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7 and no more"),
    },
    { name: "letter.pdf", mimeType: "application/pdf", buffer: Buffer.from("Dear reader") },
  ]);

  await expect(queueRow(page, "broken.pdf")).toContainText(
    "The file is damaged, so Margin can’t read it",
  );
  await expect(queueRow(page, "letter.pdf")).toContainText("Not an EPUB or PDF file");
});

test("a dropped PDF is queued, named after its file when it has no title", async ({ page }) => {
  await page.goto("/library");

  await dropFiles({ target: emptyShelfDropTarget(page), files: [UNTITLED_PDF, NOT_EPUB] });

  await expect(page).toHaveURL(/\/import$/);
  await expect(queueRow(page, "text-without-outline")).toContainText("Added to your library");
  await expect(page.getByRole("alert")).toHaveText(
    "not-an-epub.txt isn’t an EPUB or PDF, so Margin left it out.",
  );
});

test.describe("The PDF engine", () => {
  const isEngineFile = (url: string) =>
    /pdf-engine|pdf\.worker|\.(bcmap|pfb|wasm)$/.test(new URL(url).pathname);

  test("is downloaded for the first PDF, and kept for the next with no network", async ({
    page,
    context,
  }) => {
    const engineFiles: string[] = [];
    // The service worker's own requests too, so its precache counts.
    const note = (request: Request) => {
      if (isEngineFile(request.url())) engineFiles.push(request.url());
    };
    context.on("request", note);
    await page.goto("/library");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);

    await chooseFile(page, TIME_MACHINE);
    await bookCard(page, "The Time Machine").getByRole("link").first().click();
    await mainAction(page).click();
    await expect(page.getByRole("contentinfo")).toContainText("Page ");
    expect(engineFiles).toEqual([]);

    await page.goto("/library");
    await addBooks(page).click();
    await chooseFile(page, TEXT_PDF);
    expect(engineFiles).toContainEqual(expect.stringContaining("pdf-engine"));
    expect(engineFiles).toContainEqual(expect.stringContaining("pdf.worker"));

    await context.setOffline(true);
    await page.goto("/library");
    await addBooks(page).click();
    await chooseFiles(page, UNTITLED_PDF);
    await expect(queueRow(page, "text-without-outline")).toContainText("Added to your library");
    await page.goto("/library");
    await bookCard(page, "text-without-outline").getByRole("link").first().click();
    await mainAction(page).click();
    await expect(page.getByRole("contentinfo")).toContainText("Page 1 of 3");
  });

  test.describe("gone since a deploy replaced it", () => {
    // Off, or it would serve the engine it kept.
    test.use({ serviceWorkers: "block" });

    test("the reader is told to reload, and other files still join the library", async ({
      page,
    }) => {
      await page.route(/\/assets\/pdf-engine/, (route) => route.fulfill({ status: 404 }));
      await page.goto("/library");

      await chooseFiles(page, [TEXT_PDF, NO_COVER]);

      await expect(queueRow(page, "A Book Without a Cover")).toContainText("Added to your library");
      await expect(queueRow(page, "text-with-outline.pdf")).toContainText("reload Margin");
      await expectNoSeriousAxeIssues(page);
      await expectNoSidewaysScroll(page);
    });

    test("Reload Margin waits until no file is under way", async ({ page }) => {
      let answerSecond = () => {};
      const second = new Promise<void>((resolve) => (answerSecond = resolve));
      let asked = 0;
      await page.route(/\/assets\/pdf-engine/, async (route) => {
        if (++asked === 2) await second;
        await route.fulfill({ status: 404 });
      });
      await page.goto("/library");
      await chooseFiles(page, [TEXT_PDF, UNTITLED_PDF]);

      await expect(queueRow(page, "text-with-outline.pdf")).toContainText("reload Margin");
      await expect(queueRow(page, "text-without-outline.pdf")).toContainText(
        /Reading the file, \d+%/,
      );
      await expect(reloadMargin(page)).toHaveCount(0);

      answerSecond();
      await expect(reloadMargin(page)).toBeVisible();
    });
  });

  test("one press of Reload Margin brings in the version a deploy made", async ({
    page,
    baseURL,
  }) => {
    assert(baseURL);
    const site = await serveDeployedSite(baseURL);
    try {
      await page.goto(`${site.url}/library`);
      await expect
        .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
        .toBe(true);
      site.deploy();
      await chooseFiles(page, TEXT_PDF);
      await expect(queueRow(page, "text-with-outline.pdf")).toContainText("reload Margin");

      const reloaded = page.waitForEvent("load");
      await reloadMargin(page).click();
      await reloaded;

      await page.getByRole("link", { name: "Go to library" }).click();
      await chooseFiles(page, TEXT_PDF);
      await expect(queueRow(page, TEXT_PDF_TITLE)).toContainText("Added to your library");
    } finally {
      await site.close();
    }
  });

  test("a file added while Reload Margin waits for the new version isn't cut off", async ({
    page,
    baseURL,
  }) => {
    assert(baseURL);
    const site = await serveDeployedSite(baseURL);
    try {
      await page.goto(`${site.url}/library`);
      await expect
        .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
        .toBe(true);
      let release = () => {};
      site.deploy(new Promise((resolve) => (release = resolve)));
      await chooseFiles(page, TEXT_PDF);
      await reloadMargin(page).click();
      await expect(page.getByRole("button", { name: "Reloading Margin" })).toBeDisabled();

      await dropFiles({
        target: page.getByRole("table", { name: "Import queue" }),
        files: [NO_COVER],
      });
      await expect(queueRow(page, "A Book Without a Cover")).toContainText("Added to your library");
      const newVersionInCharge = page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            navigator.serviceWorker.addEventListener("controllerchange", () => resolve());
          }),
      );
      release();
      await newVersionInCharge;

      // Long enough for a reload to have started.
      await page.waitForTimeout(1_000);
      await expect(queueRow(page, "A Book Without a Cover")).toBeVisible();
    } finally {
      await site.close();
    }
  });

  test.describe("under a policy that forbids eval", () => {
    // Off, so the test can add the policy to every file as it is served.
    test.use({ serviceWorkers: "block" });

    test("parses and shows a PDF in a worker, and runs no script it carries", async ({ page }) => {
      // The policy the deployed worker is served with, here on every file.
      const [workerRule] = vercel.headers;
      const policy = workerRule?.headers.find(({ key }) => key === "Content-Security-Policy");
      assert(workerRule && policy, "vercel.json has no policy for the PDF worker");
      const isWorker = (url: string) =>
        new RegExp(`^${workerRule.source}$`).test(new URL(url).pathname);
      await page.route("**/*", async (route) => {
        const response = await route.fetch();
        const headers = { ...response.headers(), "content-security-policy": policy.value };
        if (!isWorker(route.request().url())) return route.fulfill({ response, headers });
        const probe = `try { eval("true"); console.log("worker eval ran"); } catch { console.log("worker eval refused"); }`;
        return route.fulfill({ response, headers, body: `${probe}\n${await response.text()}` });
      });
      const probed: string[] = [];
      page.on("console", (message) => {
        if (message.text().startsWith("worker eval")) probed.push(message.text());
      });
      const dialogs: string[] = [];
      page.on("dialog", (dialog) => {
        dialogs.push(dialog.message());
        void dialog.dismiss();
      });
      const workers: string[] = [];
      page.on("worker", (worker) => workers.push(worker.url()));
      const requested: string[] = [];
      page.on("request", (request) => requested.push(request.url()));
      const refused: string[] = [];
      page.on("console", (message) => {
        if (message.text().includes("Content Security Policy")) refused.push(message.text());
      });
      await page.goto("/library");
      const title = await page.title();
      // The policy is in force; checked from a timer, as Playwright's own calls are let through.
      const evalAllowed = await page.evaluate(
        () =>
          new Promise((resolve) => {
            setTimeout(() => {
              try {
                resolve(eval("true"));
              } catch {
                resolve(false);
              }
            });
          }),
      );
      expect(evalAllowed).toBe(false);
      refused.length = 0;

      await chooseFile(page, SCRIPTED_PDF);

      await expect(bookCard(page, "A PDF That Runs Scripts")).toBeVisible();
      await expect(bookCard(page, "A PDF That Runs Scripts").locator("img")).toBeVisible();
      expect(await page.title()).toBe(title);

      await bookCard(page, "A PDF That Runs Scripts").getByRole("link").first().click();
      await mainAction(page).click();
      await expect(page.getByRole("contentinfo")).toContainText("Page 1 of ");
      // One to import it, one to show it.
      const worker = expect.stringContaining("pdf.worker");
      expect(workers).toEqual([worker, worker]);
      expect(probed).toEqual(["worker eval refused", "worker eval refused"]);
      expect(dialogs).toEqual([]);
      expect(requested.filter((url) => /sandbox|quickjs/.test(url))).toEqual([]);
      expect(refused).toEqual([]);
    });
  });
});
