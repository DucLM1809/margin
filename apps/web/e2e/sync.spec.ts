import { expect, test, type Browser, type Page } from "@playwright/test";
import path from "node:path";
import { readFromDetail } from "./book-detail-page";
import { fillOver, highlight, highlightBar, swatch, tap, token } from "./highlighting";
import { distance, fromHex } from "./pixels";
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

/** How Safari on an iPhone introduces itself. */
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

/**
 * A new Device: a browser context of its own, at a desktop width. One given
 * a user agent introduces itself by it, as another kind of Device.
 */
async function newDevice({
  browser,
  baseURL,
  userAgent,
}: {
  browser: Browser;
  baseURL: string;
  userAgent?: string;
}) {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 800 },
    ...(userAgent ? { userAgent } : {}),
  });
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

/** Import the numbered-lines fixture, ending in the library with its card. */
async function importBook(page: Page) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();
  await (await chooser).setFiles(NUMBERED);
  await page.getByRole("link", { name: "Go to library" }).click();
  const card = page.getByRole("list", { name: "Books" }).getByRole("listitem");
  await expect(card).toHaveCount(1);
  return card;
}

/** Import the numbered-lines fixture and open it in the reader. */
async function importAndOpen(page: Page) {
  const card = await importBook(page);
  await card.getByRole("link").click();
  await readFromDetail(page);
  await expect(footer(page)).toContainText("Page 1 of 24");
}

/** Turn one Page forward in the reader, waiting for the next Screen. */
async function turnPage(page: Page) {
  const before = (await footer(page).textContent()) ?? "";
  // A key pressed before the Book is shown turns nothing: press again.
  await expect(async () => {
    await page.keyboard.press("ArrowRight");
    await expect(footer(page)).not.toHaveText(before, { timeout: 1_000 });
  }).toPass();
}

/** The library's Continue reading band. */
const continueReading = (page: Page) => page.getByRole("region", { name: "Continue reading" });

test("Continue reading says where and when each Book was last read", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Two Devices of their own");
  if (!baseURL) throw new Error("No baseURL");
  const email = newAddress();
  const phone = await newDevice({ browser, baseURL, userAgent: IPHONE_SAFARI });
  const desktop = await newDevice({ browser, baseURL });
  await signIn(phone, email);
  await signIn(desktop, email);
  // On the desktop the Book is imported, never opened.
  await importBook(desktop);
  await expect(continueReading(desktop)).toHaveCount(0);

  await importAndOpen(phone);
  await turnPage(phone);

  // Sync brings the phone's Reading position; the library shows it as it arrives.
  await expect(continueReading(desktop)).toContainText("On your phone, just now", {
    timeout: 15_000,
  });
  await phone.goto("/library");
  await expect(continueReading(phone)).toContainText("Here, just now");
});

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
    await turnPage(laptop);
  }
  const reached = await footerPage(laptop);

  expect(reached).toBeGreaterThanOrEqual(4);
  await expect(footer(desktop)).toContainText(`Page ${reached} of 24`, { timeout: 10_000 });
  // The other Device following along doesn't move this one back.
  await laptop.waitForTimeout(6_000);
  expect(await footerPage(laptop)).toBe(reached);
});

test("a Highlight made on one Device shows in the other's Notes and reader within 10 seconds", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Two desktop Devices");
  if (!baseURL) throw new Error("No baseURL");
  const email = newAddress();
  const laptop = await newDevice({ browser, baseURL });
  const desktop = await newDevice({ browser, baseURL });
  await signIn(laptop, email);
  await signIn(desktop, email);
  const card = await importBook(desktop);
  await importAndOpen(laptop);
  await desktop.goto("/notes");
  const quoted = desktop.getByRole("blockquote").filter({ hasText: "quick brown" });

  await highlight(laptop, { line: 2, words: "quick brown", colour: "Green" });

  // Notes, open on the desktop, lists it as it arrives.
  await expect(quoted).toBeVisible({ timeout: 10_000 });
  await expect(desktop.getByRole("listitem").filter({ has: quoted })).toContainText(
    "Green · Chapter 1, page 1",
  );

  // The reader, open on the desktop, draws it, and redraws it when it changes.
  await desktop.goto("/library");
  await card.getByRole("link").click();
  await readFromDetail(desktop);
  const green = fromHex(await token(desktop, "--reader-hl-green"));
  await expect
    .poll(async () => distance(await fillOver(desktop, { line: 2, words: "brown" }), green))
    .toBeLessThan(3);
  await tap(laptop, { line: 2, words: "quick brown" });
  await swatch(highlightBar(laptop), "Pink").click();
  await expect(swatch(highlightBar(laptop), "Pink")).toHaveAttribute("aria-pressed", "true");

  const pink = fromHex(await token(desktop, "--reader-hl-pink"));
  await expect
    .poll(async () => distance(await fillOver(desktop, { line: 2, words: "brown" }), pink), {
      timeout: 10_000,
    })
    .toBeLessThan(3);
});
