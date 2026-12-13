import { expect, type Page } from "@playwright/test";
import { importAndOpen, TIME_MACHINE } from "./library";

// Storage that is slow, broken or missing files, for the library and Book states.

export const continueCard = (page: Page) => page.getByRole("region", { name: "Continue reading" });
/** Import a Book, open it, and come back, so it shows as Continue reading. */
export async function startReading(page: Page) {
  await importAndOpen(page, TIME_MACHINE);
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(continueCard(page)).toBeVisible();
}

/**
 * Hold every read of the Books' Reading positions until the page gets a
 * "release-storage" event: an open read-write transaction on that store makes
 * the library's reads of it wait, as slow storage would. Runs in the page;
 * resolves once the hold is in place.
 */
export function lockReadingPositions() {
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
export async function holdBookReads(page: Page) {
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

export const heal = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("heal-storage")));

export const release = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("release-storage")));

/** From the next page load on, every read of many records fails until the test heals storage. */
export async function breakBookReads(page: Page) {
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
export async function breakFileStorage(page: Page) {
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

/** Delete every Book's file from this Device's storage, as a browser clearing site data might. */
export async function deleteBookFiles(page: Page) {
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
