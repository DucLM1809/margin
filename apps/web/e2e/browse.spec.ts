import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
const AWAKENING = path.join(FIXTURES, "kate-chopin_the-awakening.epub");
const FRANKENSTEIN = path.join(FIXTURES, "mary-shelley_frankenstein.epub");
const NO_COVER = path.join(FIXTURES, "synthetic/no-cover.epub");

/** Import files through the picker and go back to the library once all are added. */
async function importBooks(page: Page, files: string[]) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();
  await (await chooser).setFiles(files);
  const added = `${files.length} of ${files.length} ${files.length === 1 ? "book" : "books"} added`;
  await expect(page.getByRole("status").filter({ hasText: added })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("link", { name: "Go to your library" }).click();
  await expect(books(page).getByRole("listitem")).toHaveCount(files.length);
}

/** Open a Book, turn Screens on so it becomes Reading, and come back. */
async function startReading(page: Page, title: string) {
  await bookCard(page, title).getByRole("link").click();
  const footer = page.getByRole("contentinfo");
  await expect(footer).toContainText("Page ");
  const before = (await footer.textContent()) ?? "";
  // A narrow Screen can show less than a Page, so turn until the footer moves.
  await expect(async () => {
    await page.keyboard.press("ArrowRight");
    await expect(footer).not.toHaveText(before, { timeout: 1_000 });
  }).toPass();
  await page.getByRole("link", { name: "Back to library" }).click();
  await expect(page).toHaveURL("/library");
}

const books = (page: Page) => page.getByRole("list", { name: "Books" });
const bookCard = (page: Page, title: string) =>
  books(page).getByRole("listitem").filter({ hasText: title });
const filters = (page: Page) => page.getByRole("group", { name: "Filter books" });
const chip = (page: Page, name: string) => filters(page).getByRole("button", { name });
const search = (page: Page) => page.getByRole("searchbox", { name: "Search titles and authors" });
const shownTitles = (page: Page) => books(page).getByRole("heading").allTextContents();

test("the header counts the Books and those in progress", async ({ page }) => {
  await importBooks(page, [TIME_MACHINE, AWAKENING, FRANKENSTEIN]);
  await expect(page.getByText("3 books, 0 in progress")).toBeVisible();

  await startReading(page, "The Time Machine");

  await expect(page.getByText("3 books, 1 in progress")).toBeVisible();
});

test("the header holds the title, the summary, search and an ink Add books button", async ({
  page,
}) => {
  await importBooks(page, [TIME_MACHINE, AWAKENING]);

  await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
  await expect(page.getByText("2 books, 0 in progress")).toBeVisible();
  await expect(search(page)).toHaveAttribute("placeholder", "Search titles and authors");
  await expect(page.getByRole("button", { name: "Add books" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  // Search sits in the header, above the chips, not beside them.
  const searchBox = await search(page).boundingBox();
  const chips = await filters(page).boundingBox();
  expect(searchBox && chips && searchBox.y + searchBox.height <= chips.y).toBe(true);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("filter chips show live counts and narrow the grid, one at a time", async ({ page }) => {
  await importBooks(page, [TIME_MACHINE, AWAKENING, FRANKENSTEIN]);
  await startReading(page, "The Awakening");

  await expect(filters(page).getByRole("button")).toHaveText([
    "All 3",
    "Reading 1",
    "New 2",
    "Finished 0",
    "Favorites 0",
  ]);
  await expect(chip(page, "All 3")).toHaveAttribute("aria-pressed", "true");

  await chip(page, "New 2").click();
  await expect(chip(page, "New 2")).toHaveAttribute("aria-pressed", "true");
  await expect(chip(page, "All 3")).toHaveAttribute("aria-pressed", "false");
  expect(await shownTitles(page)).toEqual(["The Time Machine", "Frankenstein"]);

  await chip(page, "Reading 1").click();
  await expect(chip(page, "New 2")).toHaveAttribute("aria-pressed", "false");
  expect(await shownTitles(page)).toEqual(["The Awakening"]);

  await bookCard(page, "The Awakening")
    .getByRole("button", { name: "Add The Awakening to favorites" })
    .click();
  await expect(chip(page, "Favorites 1")).toBeVisible();
});

test("search narrows the grid by title or author as the reader types", async ({ page }) => {
  await importBooks(page, [TIME_MACHINE, AWAKENING, FRANKENSTEIN]);

  await search(page).pressSequentially("WELLS");
  await expect(books(page).getByRole("listitem")).toHaveCount(1);
  expect(await shownTitles(page)).toEqual(["The Time Machine"]);

  await search(page).fill("the");
  await expect(books(page).getByRole("listitem")).toHaveCount(2);
  expect(await shownTitles(page)).toEqual(["The Time Machine", "The Awakening"]);

  await search(page).fill("tolstoy");
  await expect(page.getByText("No books match that search.")).toBeVisible();
  await expect(books(page)).toHaveCount(0);

  await search(page).fill("");
  await expect(books(page).getByRole("listitem")).toHaveCount(3);
});

test("a Generated cover carries the Book's author under its title", async ({ page }) => {
  await importBooks(page, [NO_COVER]);

  const cover = bookCard(page, "A Book Without a Cover").getByTestId("book-cover");
  await expect(cover).toContainText("A Book Without a Cover");
  await expect(cover).toContainText("Margin Fixtures");
});

test("the heart adds and removes a favorite, and it is kept", async ({ page }) => {
  await importBooks(page, [TIME_MACHINE, AWAKENING]);
  const card = bookCard(page, "The Time Machine");

  await card.getByRole("button", { name: "Add The Time Machine to favorites" }).click();
  await expect(
    card.getByRole("button", { name: "Remove The Time Machine from favorites" }),
  ).toBeVisible();

  await page.reload();
  await chip(page, "Favorites 1").click();
  expect(await shownTitles(page)).toEqual(["The Time Machine"]);

  await card.getByRole("button", { name: "Remove The Time Machine from favorites" }).click();
  await expect(page.getByText("No favorites yet. Tap the heart on a cover.")).toBeVisible();
  await expect(chip(page, "Favorites 0")).toBeVisible();
});

test("an empty Favorites filter explains the heart", async ({ page }) => {
  await importBooks(page, [TIME_MACHINE]);

  await chip(page, "Favorites 0").click();

  await expect(page.getByText("No favorites yet. Tap the heart on a cover.")).toBeVisible();
  await expect(books(page)).toHaveCount(0);
});

test("the favorite pops, unless the device asks for reduced motion", async ({ page }) => {
  await importBooks(page, [TIME_MACHINE, AWAKENING]);
  const heart = (title: string) =>
    bookCard(page, title).getByRole("button", { name: `Add ${title} to favorites` });
  const animation = (title: string) =>
    bookCard(page, title)
      .getByRole("button", { name: `Remove ${title} from favorites` })
      .locator("svg")
      .evaluate((svg) => {
        const style = getComputedStyle(svg);
        return { name: style.animationName, duration: style.animationDuration };
      });

  await heart("The Time Machine").click();
  expect(await animation("The Time Machine")).toEqual({ name: "favorite-pop", duration: "0.34s" });

  await page.emulateMedia({ reducedMotion: "reduce" });
  await heart("The Awakening").click();
  expect((await animation("The Awakening")).name).toBe("none");
});

test("the library with chips, search and hearts has no serious axe issues", async ({ page }) => {
  await importBooks(page, [TIME_MACHINE, AWAKENING]);
  await bookCard(page, "The Awakening")
    .getByRole("button", { name: "Add The Awakening to favorites" })
    .click();

  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
