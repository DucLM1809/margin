import { expect, test, type Browser, type Page } from "@playwright/test";
import path from "node:path";
import { readFromDetail } from "./book-detail-page";
import { lastLink, newAddress } from "./mail-sink";

// Two Devices on one Account: two isolated browser contexts, each with its own
// storage and refresh cookie, signed in through the mail sink.

const NUMBERED = path.resolve(
  import.meta.dirname,
  "../../../fixtures/epub/synthetic/numbered-lines.epub",
);

const footer = (page: Page) => page.getByRole("contentinfo");

/** The Page number the reader's footer shows. */
async function footerPage(page: Page): Promise<number> {
  return Number(/Page (\d+) of/.exec((await footer(page).textContent()) ?? "")?.[1]);
}

/** A new Device: a browser context of its own, at a desktop width. */
async function newDevice({ browser, baseURL }: { browser: Browser; baseURL: string }) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
  return context.newPage();
}

/** Sign a Device in as `email` through the emailed link. */
async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Check your inbox" })).toBeVisible();
  await page.goto(await lastLink(page, email));
  await expect(page).toHaveURL("/library");
}

/** Import the numbered-lines fixture and open it in the reader. */
async function importAndOpen(page: Page) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();
  await (await chooser).setFiles(NUMBERED);
  await page.getByRole("link", { name: "Go to library" }).click();
  const card = page.getByRole("list", { name: "Books" }).getByRole("listitem");
  await expect(card).toHaveCount(1);
  await card.getByRole("link").click();
  await readFromDetail(page);
  await expect(footer(page)).toContainText("Page 1 of 24");
}

test("a Page turn on one Device shows the same Page on the other within 10 seconds", async ({
  browser,
  baseURL,
}, testInfo) => {
  // Both Devices are desktops here; the phone-width project has nothing more to add.
  test.skip(testInfo.project.name !== "desktop", "Two desktop Devices");
  if (!baseURL) throw new Error("No baseURL");
  const email = newAddress();
  const laptop = await newDevice({ browser, baseURL });
  const desktop = await newDevice({ browser, baseURL });
  await signIn(laptop, email);
  await signIn(desktop, email);
  await importAndOpen(laptop);
  await importAndOpen(desktop);

  // One Page turn at a time, each waiting for its Screen.
  for (let turn = 0; turn < 40 && (await footerPage(laptop)) < 4; turn++) {
    const before = (await footer(laptop).textContent()) ?? "";
    // A key pressed before the Book is shown turns nothing: press again.
    await expect(async () => {
      await laptop.keyboard.press("ArrowRight");
      await expect(footer(laptop)).not.toHaveText(before, { timeout: 1_000 });
    }).toPass();
  }
  const reached = await footerPage(laptop);

  expect(reached).toBeGreaterThanOrEqual(4);
  await expect(footer(desktop)).toContainText(`Page ${reached} of 24`, { timeout: 10_000 });
  // The other Device following along doesn't move this one back.
  await laptop.waitForTimeout(6_000);
  expect(await footerPage(laptop)).toBe(reached);
});
