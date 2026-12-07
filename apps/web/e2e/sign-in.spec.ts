import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { expectNoSeriousAxeIssues } from "./axe";
import { lastLink, newAddress } from "./mail-sink";
import { chooseFilesButton } from "./app-layout";

const NO_COVER = path.resolve(
  import.meta.dirname,
  "../../../fixtures/epub/synthetic/no-cover.epub",
);

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const emailField = (page: Page) => page.getByRole("textbox", { name: "Email" });
const sendAgain = (page: Page) => page.getByRole("button", { name: /^Send again/ });
const toast = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

/** Type an address on the email screen and send the link. */
async function requestLink(page: Page, email: string) {
  await page.goto("/sign-in");
  await expect(heading(page, "Sign in")).toBeVisible();
  await emailField(page).fill(email);
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(heading(page, "Check your inbox")).toBeVisible();
}

/** Sign in through the emailed link, as a reader does; returns the link. */
async function signIn(page: Page, email: string): Promise<string> {
  await requestLink(page, email);
  const link = await lastLink(page, email);
  await page.goto(link);
  await expect(page).toHaveURL("/library");
  return link;
}

const accountSection = (page: Page) => page.getByRole("region", { name: "Account" });

test("signs in by email: Check your inbox, then the link signs in and says so", async ({
  page,
}) => {
  const email = newAddress();

  await requestLink(page, email);

  await expect(page.getByText(`Margin sent a sign-in link to ${email}.`)).toBeVisible();
  await expect(sendAgain(page)).toBeDisabled();
  const link = await lastLink(page, email);
  expect(new URL(link).pathname).toBe("/sign-in/link");
  await page.goto(link);
  await expect(page).toHaveURL("/library");
  await expect(toast(page, `Signed in as ${email}`)).toBeVisible();
  await page.goto("/settings");
  await expect(accountSection(page)).toContainText(email);
  await expect(accountSection(page).getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("stays signed in after a reload", async ({ page }) => {
  const email = newAddress();
  await signIn(page, email);

  await page.goto("/settings");
  await page.reload();

  await expect(accountSection(page)).toContainText(email);
});

test("a used link says it no longer works", async ({ page }) => {
  const email = newAddress();
  const link = await signIn(page, email);

  await page.goto(link);

  await expect(heading(page, "This link no longer works")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send a new link" })).toBeVisible();
  await expectNoSeriousAxeIssues(page);
});

test("an expired link offers a new one, sent to the same address", async ({ page }) => {
  const email = newAddress();
  await requestLink(page, email);

  // A link the API no longer takes, as when its 15 minutes are up.
  await page.goto("/sign-in/link#token=expired-expired-expired-expired-expired-exp");
  await expect(heading(page, "This link no longer works")).toBeVisible();
  await page.getByRole("button", { name: "Send a new link" }).click();

  await expect(heading(page, "Check your inbox")).toBeVisible();
  await expect(page.getByText(`Margin sent a sign-in link to ${email}.`)).toBeVisible();
});

test("“Send again” waits 30 seconds after each send", async ({ page }) => {
  await page.clock.install();
  const email = newAddress();
  await requestLink(page, email);
  await expect(sendAgain(page)).toBeDisabled();

  await page.clock.fastForward(29_000);
  await expect(sendAgain(page)).toBeDisabled();
  await page.clock.fastForward(1_500);
  await expect(sendAgain(page)).toHaveText("Send again");
  await expect(sendAgain(page)).toBeEnabled();
  const first = await lastLink(page, email);
  await sendAgain(page).click();

  await expect(page.getByText(`Margin sent another link to ${email}.`)).toBeVisible();
  await expect(sendAgain(page)).toBeDisabled();
  expect(await lastLink(page, email)).not.toBe(first);
});

test("“Use a different email” goes back to the address, to fix it", async ({ page }) => {
  const typo = `typo-${newAddress()}`;
  await requestLink(page, typo);

  await page.getByRole("button", { name: "Use a different email" }).click();

  await expect(heading(page, "Sign in")).toBeVisible();
  await expect(emailField(page)).toHaveValue(typo);
});

test("the email screen says when an address isn't one", async ({ page }) => {
  await page.goto("/sign-in");
  await emailField(page).fill("not an address");

  await page.getByRole("button", { name: "Send link" }).click();

  await expect(page.getByRole("alert")).toHaveText(/doesn’t look like an email address/);
  await expect(emailField(page)).toBeFocused();
  await expectNoSeriousAxeIssues(page);
});

test("the welcome’s “I already have a library” leads to sign in", async ({ page }) => {
  await page.goto("/");
  await expect(heading(page, "Your books, read your way.")).toBeVisible();

  await page.getByRole("link", { name: "I already have a library" }).click();

  await expect(page).toHaveURL("/sign-in");
  await expect(heading(page, "Sign in")).toBeVisible();
});

test("Settings offers sign-in when signed out, and Sign out keeps every book", async ({ page }) => {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();
  await (await chooser).setFiles(NO_COVER);
  await page.getByRole("link", { name: "Go to library" }).click();
  const books = page.getByRole("list", { name: "Books" }).getByRole("listitem");
  await expect(books).toHaveCount(1);
  await page.goto("/settings");
  await expect(accountSection(page)).toContainText("Margin works fully without an account.");
  await expectNoSeriousAxeIssues(page);
  await accountSection(page).getByRole("link", { name: "Sign in" }).click();
  await expect(heading(page, "Sign in")).toBeVisible();
  const email = newAddress();
  await signIn(page, email);
  await page.goto("/settings");
  await expectNoSeriousAxeIssues(page);

  await accountSection(page).getByRole("button", { name: "Sign out" }).click();

  await expect(toast(page, "Signed out. Your books and notes stay on this device.")).toBeVisible();
  await expect(accountSection(page).getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(accountSection(page)).not.toContainText(email);
  await page.goto("/library");
  await expect(books).toHaveCount(1);
});

test("the sign-in screens have no serious accessibility issues and fit the window", async ({
  page,
}) => {
  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.goto("/sign-in");
  await expect(heading(page, "Sign in")).toBeVisible();
  await expectNoSeriousAxeIssues(page);
  expect(await overflow()).toBeLessThanOrEqual(0);

  await requestLink(page, newAddress());

  await expectNoSeriousAxeIssues(page);
  expect(await overflow()).toBeLessThanOrEqual(0);
});
