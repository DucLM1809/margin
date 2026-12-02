import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

const NO_COVER = path.resolve(
  import.meta.dirname,
  "../../../fixtures/epub/synthetic/no-cover.epub",
);

async function expectNoSeriousAxeIssues(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const welcomeHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Your books, read your way" });
const libraryHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Library" });

/**
 * Distinct copies of a small EPUB: each gets its own zip comment, so its
 * content hash differs and the library takes it as a new Book.
 */
function epubCopies(count: number) {
  const original = readFileSync(NO_COVER);
  // The end-of-central-directory record closes the zip; its last field is the comment length.
  const end = original.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || original.readUInt16LE(end + 20) !== 0) throw new Error("Unexpected zip");
  return Array.from({ length: count }, (_, i) => {
    const comment = Buffer.from(`copy ${i}`);
    const copy = Buffer.concat([original, comment]);
    copy.writeUInt16LE(comment.length, end + 20);
    return { name: `copy-${i}.epub`, mimeType: "application/epub+zip", buffer: copy };
  });
}

test("the first launch goes from the splash to the welcome", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveURL("/welcome");
  await expect(welcomeHeading(page)).toBeVisible();
  await expect(page.getByRole("link", { name: "Add your first book" })).toBeVisible();
  await expect(page.getByText("I already have a library")).toHaveCount(0);
});

test("later launches skip the welcome and open the library", async ({ page }) => {
  await page.goto("/");
  await expect(welcomeHeading(page)).toBeVisible();

  await page.goto("/");

  await expect(page).toHaveURL("/library");
  await expect(libraryHeading(page)).toBeVisible();
});

test("“Add your first book” leads to the empty library with import options", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("link", { name: "Add your first book" }).click();

  await expect(page).toHaveURL("/library");
  await expect(page.getByText("No books yet")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Drop .epub files here" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose files" })).toBeVisible();
});

test("the splash leaves when the library has loaded, not on a timer", async ({ page }) => {
  // Hold the library's file storage until the test lets it go.
  await page.addInitScript(() => {
    const getDirectory = navigator.storage.getDirectory.bind(navigator.storage);
    const released = new Promise((resolve) => {
      window.addEventListener("release-storage", resolve, { once: true });
    });
    navigator.storage.getDirectory = async () => {
      await released;
      return getDirectory();
    };
  });
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("Opening your library");

  // Longer than any splash timer would run.
  await page.waitForTimeout(2_000);
  await expect(page.getByRole("status")).toHaveText("Opening your library");
  await expect(welcomeHeading(page)).toHaveCount(0);

  await page.evaluate(() => window.dispatchEvent(new Event("release-storage")));

  await expect(welcomeHeading(page)).toBeVisible();
  await expect(page.getByText("Opening your library")).toHaveCount(0);
});

test("a cold start reaches a library of 100 Books within 1.5 s", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();
  await (await chooser).setFiles(epubCopies(100));
  await expect(page.getByRole("status").filter({ hasText: "100 of 100 books added" })).toBeVisible({
    timeout: 150_000,
  });

  await page.goto("/");

  // Milliseconds from the start of the navigation to the library on screen.
  const shown = await page.waitForFunction(
    () => document.querySelector("h1")?.textContent === "Library" && performance.now(),
    undefined,
    { polling: "raf" },
  );
  await expect(page).toHaveURL("/library");
  await expect(page.getByRole("list", { name: "Books" }).getByRole("listitem")).toHaveCount(100);
  expect(await shown.jsonValue()).toBeLessThanOrEqual(1_500);
});

test("the welcome has no serious accessibility issues", async ({ page }) => {
  await page.goto("/");
  await expect(welcomeHeading(page)).toBeVisible();

  await expectNoSeriousAxeIssues(page);
});

test("the welcome fits the window without sideways scrolling", async ({ page }) => {
  await page.goto("/");
  await expect(welcomeHeading(page)).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
