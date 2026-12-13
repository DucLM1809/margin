import { devices, expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoSeriousAxeIssues } from "./axe";
import { favoriteToggle } from "./book-detail-page";
import { newDevice, signIn } from "./devices";
import {
  dragOver,
  fillOver,
  highlight,
  noteField,
  noteSheet,
  selectionBar,
  token,
} from "./highlighting";
import { newAddress } from "./mail-sink";
import {
  bookCards,
  importAndOpen,
  importBooks,
  NO_COVER,
  NUMBERED,
  openBook,
  openDetail,
} from "./library";
import { distance, fromHex } from "./pixels";

const TITLE = "Numbered Lines";

const footer = (page: Page) => page.getByRole("contentinfo");
const otherDevices = (page: Page) => page.getByRole("region", { name: "On your other devices" });

async function newPhone(browser: Browser, baseURL: string) {
  const context = await browser.newContext({
    ...devices["Pixel 7"],
    viewport: { width: 390, height: 844 },
    baseURL,
  });
  return context.newPage();
}

async function footerPage(page: Page): Promise<number> {
  return Number(/Page (\d+) of/.exec((await footer(page).textContent()) ?? "")?.[1]);
}

async function turnPage(page: Page) {
  const before = (await footer(page).textContent()) ?? "";
  await expect(async () => {
    await page.keyboard.press("ArrowRight");
    await expect(footer(page)).not.toHaveText(before, { timeout: 1_000 });
  }).toPass();
}

async function linesOnScreen(page: Page): Promise<number[]> {
  try {
    const area = await page.getByRole("main").boundingBox();
    const frame = page.frames().findLast((candidate) => candidate.url().startsWith("blob:"));
    const frameBox = await (await frame?.frameElement())?.boundingBox();
    if (!area || !frame || !frameBox) return [];
    const lines = await frame.evaluate(() =>
      [...document.querySelectorAll("p[id^=line-]")].map((line) => ({
        line: Number(line.id.slice("line-".length)),
        // A line split across Screens has a box in each column it fills.
        centres: [...line.getClientRects()].map((rect) => (rect.left + rect.right) / 2),
      })),
    );
    const onScreen = (x: number) => frameBox.x + x > area.x && frameBox.x + x < area.x + area.width;
    return lines.filter(({ centres }) => centres.some(onScreen)).map(({ line }) => line);
  } catch {
    // Empty while a section is swapped in.
    return [];
  }
}

async function bookmarkButton(page: Page) {
  const show = page.getByRole("button", { name: "Show reader controls" });
  if (await show.isVisible()) await show.click();
  return page.getByRole("banner").getByRole("button", { name: "Bookmark this screen" });
}

test(
  "a phone and a desktop on one Account read at the same place, and share Highlights, Notes, Bookmarks and favourites",
  { tag: "@desktop" },
  async ({ browser, baseURL }) => {
    // Both Devices are made here; the phone project has nothing more to add.
    if (!baseURL) throw new Error("No baseURL");
    const email = newAddress();
    const phone = await newPhone(browser, baseURL);
    const desktop = await newDevice({ browser, baseURL });
    await signIn(phone, email);
    await signIn(desktop, email);
    await importAndOpen(desktop);
    await importAndOpen(phone);
    await expect(footer(desktop)).toContainText("Page 1 of 24");
    await expect(footer(phone)).toContainText("Page 1 of 24");

    await dragOver(phone, { line: 3, words: "quick brown fox" });
    await selectionBar(phone).getByRole("button", { name: "Note", exact: true }).click();
    await noteField(phone, "quick brown fox").fill("Every letter, once.");
    await noteSheet(phone).getByRole("button", { name: "Save note" }).click();
    const saved = phone.getByRole("status").filter({ hasText: "Note saved to Notes" });
    await expect(saved).toBeVisible();
    // Checked once the toast has risen in: halfway, its colours are faded.
    await saved.evaluate((toast) =>
      Promise.all(toast.getAnimations({ subtree: true }).map((animation) => animation.finished)),
    );
    await expectNoSeriousAxeIssues(phone);

    const yellow = fromHex(await token(desktop, "--reader-hl-yellow"));
    await expect
      .poll(async () => distance(await fillOver(desktop, { line: 3, words: "quick" }), yellow), {
        timeout: 10_000,
      })
      .toBeLessThan(3);
    await desktop.goto("/notes");
    const card = desktop
      .getByRole("listitem")
      .filter({ has: desktop.getByRole("blockquote").filter({ hasText: "quick brown fox" }) });
    await expect(card).toContainText("Every letter, once.");
    await expectNoSeriousAxeIssues(desktop);

    await desktop.goto("/library");
    await openBook(desktop, TITLE);
    for (let turn = 0; turn < 40 && (await footerPage(desktop)) < 4; turn++) {
      await turnPage(desktop);
    }
    const reached = await footerPage(desktop);
    expect(reached).toBeGreaterThanOrEqual(4);
    const [first] = await linesOnScreen(desktop);
    // The phone's smaller Screen holding that place may start on the Page
    // before, which its footer then names (ADR-0002).
    await expect.poll(() => linesOnScreen(phone), { timeout: 10_000 }).toContain(first);
    const phonePage = await footerPage(phone);
    expect([reached - 1, reached]).toContain(phonePage);

    await phone.context().setOffline(true);
    const bookmark = await bookmarkButton(phone);
    await bookmark.click();
    await expect(bookmark).toHaveAttribute("aria-pressed", "true");
    await phone.goto("/library");
    await openDetail(phone, TITLE);
    await favoriteToggle(phone, { title: TITLE, favorite: false }).click();
    await expect(favoriteToggle(phone, { title: TITLE, favorite: true })).toBeVisible();
    await expectNoSeriousAxeIssues(phone);
    await phone.context().setOffline(false);

    await desktop.goto("/library");
    await expect(favoriteToggle(desktop, { title: TITLE, favorite: true })).toBeVisible({
      timeout: 15_000,
    });
    await openBook(desktop, TITLE);
    await desktop.getByRole("button", { name: "Contents", exact: true }).click();
    const bookmarks = desktop
      .getByRole("dialog", { name: "Contents" })
      .getByRole("region", { name: "Bookmarks" })
      .getByRole("button");
    await expect(bookmarks).toHaveCount(1, { timeout: 15_000 });
    await expect(bookmarks).toContainText(`Page ${phonePage}`);
    await expectNoSeriousAxeIssues(desktop);
  },
);

test(
  "a Book imported only on the desktop waits on the phone in On your other devices, and importing it there brings its Highlights",
  { tag: "@desktop" },
  async ({ browser, baseURL }) => {
    if (!baseURL) throw new Error("No baseURL");
    const email = newAddress();
    const phone = await newPhone(browser, baseURL);
    const desktop = await newDevice({ browser, baseURL });
    await signIn(phone, email);
    await signIn(desktop, email);
    await importBooks(phone, NO_COVER);
    await importAndOpen(desktop);
    await highlight(desktop, { line: 2, words: "quick brown", colour: "Green" });

    await desktop.goto("/library");
    await expect(otherDevices(desktop).getByRole("listitem")).toHaveCount(1, { timeout: 15_000 });
    await expectNoSeriousAxeIssues(desktop);

    const band = otherDevices(phone);
    await expect(band.getByRole("listitem")).toHaveCount(1, { timeout: 15_000 });
    await expect(band).toContainText(TITLE);
    await expectNoSeriousAxeIssues(phone);
    const chooser = phone.waitForEvent("filechooser");
    await band.getByRole("button", { name: "Import to read" }).click();
    await (await chooser).setFiles(NUMBERED);
    await phone.getByRole("link", { name: "Go to library" }).click();
    await expect(bookCards(phone).filter({ hasText: TITLE })).toHaveCount(1);
    await expect(band).toHaveCount(0);

    await openBook(phone, TITLE);
    await expect(footer(phone)).toContainText("Page 1 of 24");
    const green = fromHex(await token(phone, "--reader-hl-green"));
    await expect
      .poll(async () => distance(await fillOver(phone, { line: 2, words: "quick" }), green))
      .toBeLessThan(3);
    await phone.goto("/notes");
    await expect(phone.getByRole("blockquote").filter({ hasText: "quick brown" })).toBeVisible();
  },
);
