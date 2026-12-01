import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
const NO_COVER = path.join(FIXTURES, "synthetic/no-cover.epub");

/** Pick a file through the empty shelf's "Choose files" button. */
async function chooseFile(page: Page, file: string) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();
  await (await chooser).setFiles(file);
}

async function expectNoSeriousAxeIssues(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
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

test("Choose files opens a picker for one .epub file", async ({ page }) => {
  await page.goto("/library");

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();

  const fileChooser = await chooser;
  expect(fileChooser.isMultiple()).toBe(false);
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
