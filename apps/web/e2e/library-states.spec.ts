import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { expectNoSeriousAxeIssues } from "./axe";
import { readFromDetail } from "./book-detail-page";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");

const libraryHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Library" });
const books = (page: Page) => page.getByRole("list", { name: "Books" });
const continueCard = (page: Page) => page.getByRole("region", { name: "Continue reading" });
const loading = (page: Page) =>
  page.getByRole("status").filter({ hasText: "Loading your library" });
const loadError = (page: Page) => page.getByRole("heading", { name: "Your library didn’t load" });
const offlineBanner = (page: Page) => page.getByRole("status").filter({ hasText: "offline" });

/** Import a Book through the picker, open it, and come back, so it shows as Continue reading. */
async function importAndOpen(page: Page, file: string) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /^Choose (EPUB )?files/ }).click();
  await (await chooser).setFiles(file);
  await page.getByRole("link", { name: "Go to library" }).click();
  await books(page).getByRole("listitem").first().getByRole("link").click();
  await readFromDetail(page);
  await expect(page.getByRole("contentinfo")).toContainText("Page ");
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(continueCard(page)).toBeVisible();
}

/**
 * Hold every read of the Books' Reading positions until the page gets a
 * "release-storage" event: an open read-write transaction on that store makes
 * the library's reads of it wait, as slow storage would. Runs in the page;
 * resolves once the hold is in place.
 */
function lockReadingPositions() {
  return new Promise<void>((resolve) => {
    const request = indexedDB.open("margin");
    request.onsuccess = () => {
      let released = false;
      window.addEventListener("release-storage", () => (released = true), { once: true });
      const store = request.result
        .transaction("readingPositions", "readwrite")
        .objectStore("readingPositions");
      // Keep the transaction alive with one request after another.
      const keepAlive = () => {
        if (!released) store.count().onsuccess = keepAlive;
      };
      keepAlive();
      resolve();
    };
  });
}

/** From the next page load on, hold the library's reads of the Books until `release()`. */
async function holdBookReads(page: Page) {
  await page.addInitScript(`{
      const held = (${lockReadingPositions.toString()})();
      const getDirectory = navigator.storage.getDirectory.bind(navigator.storage);
      // The library opens only once the hold is in place.
      navigator.storage.getDirectory = async () => {
        await held;
        return getDirectory();
      };
    }`);
  return { release: () => release(page) };
}

const heal = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("heal-storage")));

const release = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("release-storage")));

/** From the next page load on, every read of many records fails until the test heals storage. */
async function breakBookReads(page: Page) {
  await page.addInitScript(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- put back on the prototype below, so `this` stays a store.
    const getAll = IDBObjectStore.prototype.getAll;
    let broken = true;
    window.addEventListener("heal-storage", () => (broken = false), { once: true });
    IDBObjectStore.prototype.getAll = function (...args) {
      if (broken) throw new DOMException("Storage failed (test)", "UnknownError");
      return getAll.apply(this, args);
    };
  });
}

/** From the next page load on, the library's file storage fails to open until the test heals it. */
async function breakFileStorage(page: Page) {
  await page.addInitScript(() => {
    const getDirectory = navigator.storage.getDirectory.bind(navigator.storage);
    let broken = true;
    window.addEventListener("heal-storage", () => (broken = false), { once: true });
    navigator.storage.getDirectory = () =>
      broken
        ? Promise.reject(new DOMException("Storage failed (test)", "UnknownError"))
        : getDirectory();
  });
}

test.describe("loading", () => {
  test("skeletons in the library’s shape hold the layout until the Books appear", async ({
    page,
  }) => {
    await importAndOpen(page, TIME_MACHINE);
    const loaded = {
      headingTop: (await libraryHeading(page).boundingBox())?.y,
      band: await continueCard(page).boundingBox(),
    };
    const hold = await holdBookReads(page);

    await page.reload();

    await expect(loading(page)).toBeAttached();
    await expect(libraryHeading(page)).toBeVisible();
    const skeleton = page.getByTestId("continue-skeleton");
    await expect(skeleton).toBeVisible();
    await expect(skeleton.locator("[data-skeleton]").first()).toBeVisible();
    await expect(page.getByTestId("chips-skeleton").locator("[data-skeleton]")).toHaveCount(5);
    await expect(page.getByTestId("grid-skeleton")).toBeVisible();
    expect((await libraryHeading(page).boundingBox())?.y).toBe(loaded.headingTop);
    expect(await skeleton.boundingBox()).toEqual(loaded.band);
    await expectNoSeriousAxeIssues(page);

    await hold.release();

    await expect(books(page).getByRole("listitem")).toHaveCount(1);
    await expect(loading(page)).toHaveCount(0);
    expect(await continueCard(page).boundingBox()).toEqual(loaded.band);
  });

  test("the skeleton shimmers every 1.5 s, and is still under reduced motion", async ({ page }) => {
    await importAndOpen(page, TIME_MACHINE);
    await holdBookReads(page);
    await page.reload();
    const block = page.getByTestId("continue-skeleton").locator("[data-skeleton]").first();
    await expect(block).toBeVisible();

    const animation = () =>
      block.evaluate((element) => {
        const style = getComputedStyle(element);
        return { name: style.animationName, duration: style.animationDuration };
      });
    expect(await animation()).toEqual({ name: "shimmer", duration: "1.5s" });

    await page.emulateMedia({ reducedMotion: "reduce" });
    expect((await animation()).name).toBe("none");
  });
});

test.describe("errors", () => {
  test("a failed read of the Books says the library didn’t load, and Try again recovers", async ({
    page,
  }) => {
    await importAndOpen(page, TIME_MACHINE);
    await breakBookReads(page);

    await page.reload();

    await expect(loadError(page)).toBeVisible();
    await expect(books(page)).toHaveCount(0);
    await expectNoSeriousAxeIssues(page);

    // Still broken: Try again shows its progress, then the error once more.
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(loadError(page)).toBeVisible();

    await heal(page);
    await page.getByRole("button", { name: "Try again" }).click();

    await expect(books(page).getByRole("listitem")).toHaveCount(1);
    await expect(loadError(page)).toHaveCount(0);
  });

  test("Try again shows its progress while it runs", async ({ page }) => {
    await importAndOpen(page, TIME_MACHINE);
    await breakBookReads(page);
    await page.reload();
    await expect(loadError(page)).toBeVisible();

    // Heal, but hold the reads, so the retry stays under way.
    await page.evaluate(lockReadingPositions);
    await heal(page);
    await page.getByRole("button", { name: "Try again" }).click();

    await expect(page.getByRole("progressbar", { name: "Trying again" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeDisabled();

    await release(page);
    await expect(books(page).getByRole("listitem")).toHaveCount(1);
  });

  test("Open Settings goes to Settings", async ({ page }) => {
    await importAndOpen(page, TIME_MACHINE);
    await breakBookReads(page);
    await page.reload();
    await expect(loadError(page)).toBeVisible();

    await page.getByRole("link", { name: "Open Settings" }).click();

    await expect(page).toHaveURL("/settings");
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  });

  test("storage that fails to open shows the same error, on every screen", async ({ page }) => {
    await breakFileStorage(page);

    await page.goto("/import");

    await expect(loadError(page)).toBeVisible();
    await expect(page.getByText("Opening your library")).toHaveCount(0);
    await expectNoSeriousAxeIssues(page);

    await page.getByRole("link", { name: "Open Settings" }).click();
    await expect(page).toHaveURL("/settings");
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    // Settings shows the error in place of the Reading defaults and their sample page.
    await expect(loadError(page)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Reading defaults" })).toHaveCount(0);
    await expect(page.getByRole("img", { name: "Sample page" })).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
    await expectNoSeriousAxeIssues(page);

    await heal(page);
    await page.getByRole("button", { name: "Try again" }).click();

    await expect(page.getByRole("heading", { name: "Reading defaults" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Sample page" })).toBeVisible();
    await expect(loadError(page)).toHaveCount(0);
  });

  test("a first launch that failed still welcomes the reader once Try again works", async ({
    page,
  }) => {
    await breakFileStorage(page);
    await page.goto("/");
    await expect(loadError(page)).toBeVisible();

    await heal(page);
    await page.getByRole("button", { name: "Try again" }).click();

    await expect(page).toHaveURL("/welcome");
    await expect(page.getByRole("heading", { name: "Your books, read your way" })).toBeVisible();
  });

  test("the error fits the window without sideways scrolling", async ({ page }) => {
    await breakFileStorage(page);
    await page.goto("/library");
    await expect(loadError(page)).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

/** Delete every Book's file from this Device's storage, as a browser clearing site data might. */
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

const generalBookError = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Margin can’t open this book" });
const removeFromLibrary = (page: Page) => page.getByRole("button", { name: "Remove from library" });

test.describe("a Book that can’t be opened", () => {
  test("a Book whose file is missing is named, and Remove takes it off until it is imported again", async ({
    page,
  }) => {
    await importAndOpen(page, TIME_MACHINE);
    await deleteBookFiles(page);

    await books(page).getByRole("listitem").first().getByRole("link").click();
    await readFromDetail(page);

    const alert = page.getByRole("alert");
    await expect(
      alert.getByRole("heading", { level: 1, name: "The Time Machine can’t be opened" }),
    ).toBeVisible();
    await expect(alert).toContainText("Its file is no longer on this device");
    await expect(page.getByTestId("book-cover")).toBeVisible();
    await expectNoSeriousAxeIssues(page);

    await removeFromLibrary(page).click();

    const toast = page.getByRole("status").filter({ hasText: "removed from your library" });
    await expect(toast).toContainText("The Time Machine removed from your library");
    await expect(toast).toContainText("Bookmarks and Reading position");
    await expect(toast.getByRole("button", { name: "Undo" })).toHaveCount(0);
    await expect(removeFromLibrary(page)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Back to library" })).toBeFocused();
    // Let the Toast finish rising in, so axe measures its settled colours.
    await toast.evaluate(async (element) => {
      await Promise.all(element.getAnimations({ subtree: true }).map((a) => a.finished));
    });
    await expectNoSeriousAxeIssues(page);

    await page.getByRole("link", { name: "Back to library" }).click();

    await expect(page).toHaveURL("/library");
    await expect(page.getByRole("link", { name: /The Time Machine/ })).toHaveCount(0);

    // Importing the file again brings the Book back.
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: /^Choose (EPUB )?files/ }).click();
    await (await chooser).setFiles(TIME_MACHINE);
    await page.getByRole("link", { name: "Go to library" }).click();
    await expect(books(page).getByRole("listitem")).toHaveCount(1);
    await books(page).getByRole("listitem").first().getByRole("link").click();
    await readFromDetail(page);
    await expect(page.getByRole("contentinfo")).toContainText("Page ");
  });

  test("an unknown Book shows the general message without Remove", async ({ page }) => {
    await page.goto("/read/no-such-book");

    await expect(generalBookError(page)).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("It isn’t in your library");
    await expect(removeFromLibrary(page)).toHaveCount(0);
    await expect(page.getByTestId("book-cover")).toHaveCount(0);
    await expectNoSeriousAxeIssues(page);
  });

  test("Back to library and the top bar’s Library link both go to the Library", async ({
    page,
  }) => {
    await page.goto("/read/no-such-book");
    await expect(generalBookError(page)).toBeVisible();
    await page.getByRole("link", { name: "Back to library" }).click();
    await expect(libraryHeading(page)).toBeVisible();

    await page.goto("/read/no-such-book");
    await expect(generalBookError(page)).toBeVisible();
    await page.getByRole("banner").getByRole("link", { name: "Library", exact: true }).click();
    await expect(page).toHaveURL("/library");
    await expect(libraryHeading(page)).toBeVisible();
  });
});

test.describe("offline", () => {
  test("going offline shows the banner, and coming back hides it", async ({ page, context }) => {
    await page.goto("/library");
    await expect(libraryHeading(page)).toBeVisible();
    await expect(offlineBanner(page)).toHaveCount(0);

    await context.setOffline(true);

    await expect(offlineBanner(page)).toContainText("Everything still works");
    await expectNoSeriousAxeIssues(page);
    // Checking again while still offline keeps the banner.
    await page.getByRole("button", { name: "Check again" }).click();
    await expect(offlineBanner(page)).toBeVisible();

    await context.setOffline(false);

    await expect(offlineBanner(page)).toHaveCount(0);
  });

  test("reading and import still work offline", async ({ page, context }) => {
    await page.goto("/library");
    await expect(libraryHeading(page)).toBeVisible();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    await page.reload();
    await expect(offlineBanner(page)).toBeVisible();

    await importAndOpen(page, TIME_MACHINE);

    await expect(offlineBanner(page)).toBeVisible();
  });
});
