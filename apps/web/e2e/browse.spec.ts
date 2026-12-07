import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { isDesktop } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import { readFromDetail } from "./book-detail-page";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
const AWAKENING = path.join(FIXTURES, "kate-chopin_the-awakening.epub");
const FRANKENSTEIN = path.join(FIXTURES, "mary-shelley_frankenstein.epub");
const NO_COVER = path.join(FIXTURES, "synthetic/no-cover.epub");

/** Import files through the picker and go back to the library once all are added. */
async function importBooks(page: Page, files: string[]) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /^Choose (EPUB )?files/ }).click();
  await (await chooser).setFiles(files);
  const added = `${files.length} of ${files.length} ${files.length === 1 ? "book" : "books"} added`;
  await expect(page.getByRole("status").filter({ hasText: added })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("link", { name: "Go to library" }).click();
  await expect(books(page).getByRole("listitem")).toHaveCount(files.length);
}

/** Open a Book, turn Screens on so it becomes Reading, and come back. */
async function startReading(page: Page, title: string) {
  await bookCard(page, title).getByRole("link").click();
  await readFromDetail(page);
  const footer = page.getByRole("contentinfo");
  await expect(footer).toContainText("Page ");
  const before = (await footer.textContent()) ?? "";
  // A narrow Screen can show less than a Page, so turn until the footer moves.
  await expect(async () => {
    await page.keyboard.press("ArrowRight");
    await expect(footer).not.toHaveText(before, { timeout: 1_000 });
  }).toPass();
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page).toHaveURL("/library");
}

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

const books = (page: Page) => page.getByRole("list", { name: "Books" });
const bookCard = (page: Page, title: string) =>
  books(page).getByRole("listitem").filter({ hasText: title });
const filters = (page: Page) => page.getByRole("group", { name: "Filter books" });
const chip = (page: Page, name: string) => filters(page).getByRole("button", { name });
const search = (page: Page) => page.getByRole("searchbox", { name: "Search titles and authors" });
const shownTitles = (page: Page) => books(page).getByRole("heading").allTextContents();
const band = (page: Page) => page.getByRole("region", { name: "Continue reading" });
const bandItem = (page: Page, title: string) =>
  band(page).getByRole("listitem").filter({ hasText: title });
const isWide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024;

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

  await expectNoSidewaysScroll(page);
});

test("the band holds the three unfinished Books opened last (one on a phone), and Resume picks up where it was left", async ({
  page,
}) => {
  await importBooks(page, [TIME_MACHINE, AWAKENING, FRANKENSTEIN, NO_COVER]);
  await expect(band(page)).toHaveCount(0);

  for (const title of [
    "The Time Machine",
    "The Awakening",
    "Frankenstein",
    "A Book Without a Cover",
  ]) {
    await startReading(page, title);
  }

  if (!isDesktop(page)) {
    // On a phone (Main) one card: the unfinished Book opened last.
    await expect(band(page)).toContainText("A Book Without a Cover");
    await expect(band(page)).not.toContainText("Frankenstein");
    const where =
      (await band(page)
        .getByText(/page \d+ of \d+/i)
        .textContent()) ?? "";
    const [, pageNumber, pageCount] = /page (\d+) of (\d+)/i.exec(where) ?? [];
    await expectNoSidewaysScroll(page);
    await band(page).getByRole("link", { name: "Resume" }).click();
    await expect(page.getByRole("contentinfo")).toContainText(`Page ${pageNumber} of ${pageCount}`);
    return;
  }

  const items = band(page).getByRole("listitem");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText("A Book Without a Cover");
  await expect(items.nth(1)).toContainText("Frankenstein");
  await expect(items.nth(2)).toContainText("The Awakening");
  await expect(band(page)).not.toContainText("The Time Machine");

  const frankenstein = bandItem(page, "Frankenstein");
  await expect(frankenstein).toContainText(/Shelley/);
  await expect(frankenstein).toContainText(/\d+%/);
  await expect(frankenstein.getByRole("progressbar")).toBeVisible();
  const where = (await frankenstein.getByText(/page \d+ of \d+/i).textContent()) ?? "";
  const [, pageNumber, pageCount] = /page (\d+) of (\d+)/i.exec(where) ?? [];
  if (isWide(page)) {
    // Side by side on a wide window.
    const tops = await Promise.all(
      [0, 1, 2].map(async (index) => (await items.nth(index).boundingBox())?.y),
    );
    expect(new Set(tops).size).toBe(1);
  }
  await expectNoSidewaysScroll(page);

  await frankenstein.getByRole("link", { name: "Resume" }).click();

  await expect(page.getByRole("contentinfo")).toContainText(`Page ${pageNumber} of ${pageCount}`);
});

test("All books heads the grid, with the filter chips beside it", async ({ page }) => {
  await importBooks(page, [TIME_MACHINE, AWAKENING]);

  const heading = page.getByRole("heading", { level: 2, name: "All books" });
  await expect(heading).toBeVisible();
  const chipBox = await chip(page, "All 2").boundingBox();
  expect(chipBox?.height).toBe(40);
  if (isWide(page)) {
    const headingBox = await heading.boundingBox();
    const filtersBox = await filters(page).boundingBox();
    expect(headingBox && filtersBox && filtersBox.x > headingBox.x + headingBox.width).toBe(true);
    // Beside it: the chips' row is centred on the heading.
    expect(
      Math.abs(
        (headingBox?.y ?? 0) +
          (headingBox?.height ?? 0) / 2 -
          ((filtersBox?.y ?? 0) + (filtersBox?.height ?? 0) / 2),
      ),
    ).toBeLessThanOrEqual(1);
  }
  await expectNoSidewaysScroll(page);
});

test("a grid card shows its title on one line, the author and the status, with the heart on the cover's corner", async ({
  page,
}) => {
  await importBooks(page, [TIME_MACHINE, AWAKENING]);
  const card = bookCard(page, "The Time Machine");

  const title = card.getByRole("heading", { name: "The Time Machine" });
  expect(
    await title.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        whiteSpace: style.whiteSpace,
        textOverflow: style.textOverflow,
        fontWeight: style.fontWeight,
      };
    }),
  ).toEqual({ whiteSpace: "nowrap", textOverflow: "ellipsis", fontWeight: "700" });
  await expect(card).toContainText(/Wells/);
  await expect(card).toContainText("New");

  const heart = card.getByRole("button", { name: "Add The Time Machine to favorites" });
  const heartBox = await heart.boundingBox();
  const coverBox = await card.getByTestId("book-cover").boundingBox();
  expect(heartBox?.width).toBe(44);
  expect(heartBox?.height).toBe(44);
  // Centred 14 px in from the cover's top-right corner.
  expect((heartBox?.x ?? 0) + 22).toBeCloseTo((coverBox?.x ?? 0) + (coverBox?.width ?? 0) - 14, 0);
  expect((heartBox?.y ?? 0) + 22).toBeCloseTo((coverBox?.y ?? 0) + 14, 0);

  // Reached from the card's link by keyboard, and pressed with Enter.
  await card.getByRole("link").focus();
  await page.keyboard.press("Tab");
  await expect(heart).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    card.getByRole("button", { name: "Remove The Time Machine from favorites" }),
  ).toBeVisible();
  await expect(chip(page, "Favorites 1")).toBeVisible();
});

test("empty results read as a hand-lettered note in muted ink", async ({ page }) => {
  await importBooks(page, [TIME_MACHINE]);

  await search(page).fill("tolstoy");

  const note = page.getByText("No books match that search.");
  await expect(note).toBeVisible();
  expect(
    await note.evaluate((element) => {
      const style = getComputedStyle(element);
      return { font: style.fontFamily.split(",")[0], size: style.fontSize, color: style.color };
    }),
  ).toEqual({ font: '"Gochi Hand"', size: "24px", color: "rgb(92, 83, 72)" });
  await expectNoSeriousAxeIssues(page);
  await expectNoSidewaysScroll(page);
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

test("the library with its band, chips, search and hearts has no serious axe issues", async ({
  page,
}) => {
  await importBooks(page, [TIME_MACHINE, AWAKENING]);
  await startReading(page, "The Time Machine");
  await expect(band(page)).toBeVisible();
  await bookCard(page, "The Awakening")
    .getByRole("button", { name: "Add The Awakening to favorites" })
    .click();

  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  await expectNoSidewaysScroll(page);
});
