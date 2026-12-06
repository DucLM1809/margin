import { expect, test, type Browser, type Page } from "@playwright/test";
import path from "node:path";
import { expectNoSeriousAxeIssues } from "./axe";
import { readFromDetail } from "./book-detail-page";
import { fillOver, highlight, token } from "./highlighting";
import { distance, fromHex } from "./pixels";
import { lastLink, newAddress } from "./mail-sink";
import { choose } from "./reading-controls";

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
 * A new Device: a browser context of its own, at a desktop width unless
 * given another. One given a user agent introduces itself by it, as another
 * kind of Device.
 */
async function newDevice({
  browser,
  baseURL,
  userAgent,
  viewport = { width: 1280, height: 800 },
}: {
  browser: Browser;
  baseURL: string;
  userAgent?: string;
  viewport?: { width: number; height: number };
}) {
  const context = await browser.newContext({
    baseURL,
    viewport,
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

  // The reader, open on the desktop, draws the next one as it arrives.
  await desktop.goto("/library");
  await card.getByRole("link").click();
  await readFromDetail(desktop);
  const pink = fromHex(await token(desktop, "--reader-hl-pink"));
  await expect
    .poll(async () => distance(await fillOver(desktop, { line: 5, words: "lazy" }), pink))
    .toBeGreaterThan(10);

  await highlight(laptop, { line: 5, words: "lazy dog", colour: "Pink" });

  await expect
    .poll(async () => distance(await fillOver(desktop, { line: 5, words: "lazy" }), pink), {
      timeout: 10_000,
    })
    .toBeLessThan(3);
});

test("a Book imported only on another Device waits in On your other devices until its file is imported here", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Two Devices of their own");
  if (!baseURL) throw new Error("No baseURL");
  const email = newAddress();
  const desktop = await newDevice({ browser, baseURL });
  const phone = await newDevice({
    browser,
    baseURL,
    userAgent: IPHONE_SAFARI,
    viewport: { width: 390, height: 844 },
  });
  await signIn(desktop, email);
  await signIn(phone, email);
  await importAndOpen(desktop);
  await turnPage(desktop);

  // The phone's library has no Book of its own, and lists the desktop's below.
  const band = phone.getByRole("region", { name: "On your other devices" });
  await expect(band).toBeVisible({ timeout: 15_000 });
  await expect(band.getByRole("listitem")).toHaveCount(1);
  await expect(band).toContainText("Numbered Lines");
  await expect(band.getByRole("progressbar")).toBeVisible();
  await expect(band.getByRole("link")).toHaveCount(0);
  await expect(phone.getByRole("list", { name: "Books" })).toHaveCount(0);
  await expectNoSeriousAxeIssues(phone);

  const chooser = phone.waitForEvent("filechooser");
  await band.getByRole("button", { name: "Import to read" }).click();
  await (await chooser).setFiles(NUMBERED);
  await phone.getByRole("link", { name: "Go to library" }).click();

  // Now a Book here, read where the desktop left it.
  const card = phone.getByRole("list", { name: "Books" }).getByRole("listitem");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Numbered Lines");
  await expect(band).toHaveCount(0);
  await expect(card.getByRole("progressbar")).toBeVisible();
  await expectNoSeriousAxeIssues(phone);
});

/** How the Book's text is set in the reader right now, or null while a section is swapped in. */
async function bookText(page: Page) {
  const frame = page.frames().findLast((candidate) => candidate.url().startsWith("blob:"));
  if (!frame) return null;
  try {
    return await frame.evaluate(() => ({
      colour: getComputedStyle(document.querySelector("body p") ?? document.body).color,
      size: getComputedStyle(document.documentElement).fontSize,
    }));
  } catch {
    return null;
  }
}

test("a theme chosen on one Device re-themes the reader open on the other, leaving its text size", async ({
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
  await importAndOpen(phone);
  const themed = phone.locator("[data-reader-theme]").first();
  await expect(themed).toHaveAttribute("data-reader-theme", "paper");
  await expect.poll(async () => (await bookText(phone))?.size).toBe("18px");

  await desktop.goto("/settings");
  await choose(desktop, { setting: "Text size", option: "22 px" });
  await choose(desktop, { setting: "Theme", option: "Night" });

  // Night's text colour (design tokens), within 10 s of the change.
  await expect(themed).toHaveAttribute("data-reader-theme", "night", { timeout: 10_000 });
  await expect
    .poll(async () => (await bookText(phone))?.colour, { timeout: 10_000 })
    .toBe("rgb(232, 223, 207)");
  expect((await bookText(phone))?.size).toBe("18px");
});
