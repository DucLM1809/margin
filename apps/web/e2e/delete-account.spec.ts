import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { expectNoSeriousAxeIssues } from "./axe";
import { lastLink, newAddress } from "./mail-sink";
import { chooseFilesButton } from "./app-layout";

const NO_COVER = path.resolve(
  import.meta.dirname,
  "../../../fixtures/epub/synthetic/no-cover.epub",
);

const toast = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
const accountSection = (page: Page) => page.getByRole("region", { name: "Account" });
const deleteButton = (page: Page) =>
  accountSection(page).getByRole("button", { name: "Delete Account" });
const confirm = (page: Page) => page.getByRole("group", { name: /^Delete your Account\?/ });
const books = (page: Page) => page.getByRole("list", { name: "Books" }).getByRole("listitem");

/** Sign in through the emailed link, as a reader does. */
async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Check your inbox" })).toBeVisible();
  await page.goto(await lastLink(page, email));
  await expect(page).toHaveURL("/library");
}

/** Import one Book on this Device. */
async function importBook(page: Page) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();
  await (await chooser).setFiles(NO_COVER);
  await page.getByRole("link", { name: "Go to library" }).click();
  await expect(books(page)).toHaveCount(1);
}

test("Delete Account asks first, and Keep it keeps the Account", async ({ page }) => {
  const email = newAddress();
  await signIn(page, email);
  await page.goto("/settings");

  await deleteButton(page).click();

  await expect(confirm(page)).toContainText(
    "Delete your Account? Margin’s copy of your highlights, notes and places is erased, and every device is signed out. Books and notes on your devices stay.",
  );
  await expect(confirm(page).getByRole("button", { name: "Keep it" })).toBeFocused();
  await expectNoSeriousAxeIssues(page);
  await confirm(page).getByRole("button", { name: "Keep it" }).click();
  await expect(confirm(page)).toBeHidden();
  await expect(deleteButton(page)).toBeFocused();

  // Escape keeps it too.
  await deleteButton(page).click();
  await page.keyboard.press("Escape");
  await expect(confirm(page)).toBeHidden();
  await expect(deleteButton(page)).toBeFocused();

  await page.reload();
  await expect(accountSection(page)).toContainText(email);
});

test("Delete signs out this Device and the others, each keeping its books", async ({
  page,
  browser,
}) => {
  const email = newAddress();
  await importBook(page);
  await signIn(page, email);
  // Another Device on the Account: a browser of its own.
  const other = await (await browser.newContext()).newPage();
  await importBook(other);
  await signIn(other, email);
  await page.goto("/settings");

  await deleteButton(page).click();
  await confirm(page).getByRole("button", { name: "Delete", exact: true }).click();

  const deleted = toast(page, "Account deleted. Your books and notes stay on this device.");
  await expect(deleted).toBeVisible();
  await expect(accountSection(page).getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(accountSection(page)).not.toContainText(email);
  // Checked once the toast has risen in: mid-animation its colours are part-way.
  await deleted.evaluate(async (element) => {
    await Promise.all(element.getAnimations({ subtree: true }).map((a) => a.finished));
  });
  await expectNoSeriousAxeIssues(page);
  await page.goto("/library");
  await expect(books(page)).toHaveCount(1);
  // The other Device, open on its library, learns on its next request to the
  // API (Sync asks every few seconds) and says so. Not reloaded first: the
  // notice is for the page that learned it.
  await expect(
    other.getByRole("status").filter({
      hasText: "This device was signed out. Your books and notes are still here.",
    }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(books(other)).toHaveCount(1);
  await other.goto("/settings");
  await expect(accountSection(other).getByRole("link", { name: "Sign in" })).toBeVisible();
});

test("Delete that can't reach Margin says so, and stays signed in", async ({ page }) => {
  const email = newAddress();
  await signIn(page, email);
  await page.goto("/settings");
  await page.route("**/api/v1/account", (route) => route.abort("internetdisconnected"));

  await deleteButton(page).click();
  await confirm(page).getByRole("button", { name: "Delete", exact: true }).click();

  await expect(page.getByRole("alert")).toHaveText(
    "Margin couldn’t delete your Account. Check your connection and try again.",
  );
  await expect(confirm(page).getByRole("button", { name: "Delete", exact: true })).toBeEnabled();
  await expectNoSeriousAxeIssues(page);
  await page.unroute("**/api/v1/account");
  await page.reload();
  await expect(accountSection(page)).toContainText(email);
});
