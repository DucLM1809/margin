import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { choose } from "./reading-controls";
import { readFromDetail } from "./book-detail-page";
import { chooseFilesButton, isDesktop } from "./app-layout";
import { skipIntro } from "./first-launch";

// The Phase 0–1 gate: a real EPUB imports and reads with no network.

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");

const footer = (page: Page) => page.getByRole("contentinfo");
const books = (page: Page) => page.getByRole("list", { name: "Books" });
const offlineBanner = (page: Page) => page.getByRole("status").filter({ hasText: "offline" });
const textAndTheme = (page: Page) => page.getByRole("dialog", { name: "Text and theme" });

/** The Page number the footer shows. */
async function footerPage(page: Page): Promise<number> {
  return Number(/Page (\d+) of/.exec((await footer(page).textContent()) ?? "")?.[1]);
}

/** What the reader announces for the Screen showing: it changes with every Page turn. */
const announcement = (page: Page) => page.getByRole("status").filter({ hasText: /^Page \d+ of/ });

/** Press an arrow key and wait for the Screen it turns to. */
async function turn(page: Page, key: "ArrowLeft" | "ArrowRight") {
  const before = await announcement(page).textContent();
  await page.keyboard.press(key);
  // Raw text: the announcement may differ only by a trailing no-break space.
  await expect.poll(() => announcement(page).textContent()).not.toBe(before);
}

/** The reader's theme and text size right now. */
/**
 * The start of the first paragraph with text on the Screen, so two Screens on
 * one Page tell apart; empty while a section is swapped in.
 */
async function firstTextOnScreen(page: Page): Promise<string> {
  try {
    const area = await page.getByRole("main").boundingBox();
    const frame = page.frames().findLast((f) => f.url().startsWith("blob:"));
    const frameBox = await (await frame?.frameElement())?.boundingBox();
    if (!area || !frame || !frameBox) return "";
    const paragraphs = await frame.evaluate(() =>
      [...document.querySelectorAll("p")].map((p) => ({
        // A paragraph split across Screens has a box in each column it fills.
        centres: [...p.getClientRects()].map((rect) => (rect.left + rect.right) / 2),
        text: (p.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60),
      })),
    );
    const onScreen = (x: number) => frameBox.x + x > area.x && frameBox.x + x < area.x + area.width;
    return paragraphs.find(({ centres, text }) => text && centres.some(onScreen))?.text ?? "";
  } catch {
    return "";
  }
}

async function readerLook(page: Page) {
  const theme = await page.locator("[data-reader-theme]").first().getAttribute("data-reader-theme");
  const frame = page.frames().findLast((f) => f.url().startsWith("blob:"));
  const fontSize = await frame
    ?.evaluate(() => getComputedStyle(document.documentElement).fontSize)
    .catch(() => null);
  return { theme, fontSize: fontSize ?? null };
}

test("after one online visit, the app imports and reads a Book with the network off", async ({
  page,
  context,
}) => {
  // One online visit installs the app shell.
  await page.goto("/");
  await skipIntro(page);
  await expect(page).toHaveURL("/welcome");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await context.setOffline(true);
  // Anything the app asks the network for from here on fails, and fails this test.
  const reachedForNetwork: string[] = [];
  page.on("requestfailed", (request) => {
    if (/^https?:/.test(request.url())) reachedForNetwork.push(request.url());
  });

  // Starting the installed app again, offline.
  await page.goto("/library");
  // A phone raises the offline pop-up only for what needs the network.
  if (isDesktop(page)) {
    await expect(offlineBanner(page)).toBeVisible();
  } else {
    await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
    await expect(offlineBanner(page)).toHaveCount(0);
  }

  // Import a fixture.
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();
  await (await chooser).setFiles(TIME_MACHINE);
  await expect(page.getByText("1 of 1 book added")).toBeVisible();
  await page.getByRole("link", { name: "Go to library" }).click();
  await expect(books(page).getByRole("listitem")).toHaveCount(1);

  // Open it.
  await books(page)
    .getByRole("listitem")
    .filter({ hasText: "The Time Machine" })
    .getByRole("link")
    .click();
  await readFromDetail(page);
  await expect(footer(page)).toContainText(/Page 1 of \d+/);

  // Turn Screens, past the front matter (all on Page 1) into the text.
  while ((await footerPage(page)) < 3) await turn(page, "ArrowRight");
  await turn(page, "ArrowLeft");
  expect(await footerPage(page)).toBeGreaterThan(1);

  // Change Reading settings, with a typeface the app has not used yet.
  await page.getByRole("button", { name: "Text and theme" }).click();
  await expect(textAndTheme(page)).toBeVisible();
  await choose(page, { setting: "Text size", option: "24 px" });
  await choose(page, { setting: "Typeface", option: "Atkinson Hyperlegible" });
  await choose(page, { setting: "Theme", option: "Night" });
  await page.getByRole("button", { name: "Close text and theme" }).click();
  await expect(textAndTheme(page)).toHaveCount(0);
  await expect.poll(() => readerLook(page)).toEqual({ theme: "night", fontSize: "24px" });
  const left = await footerPage(page);
  let leftText = "";
  await expect.poll(async () => (leftText = await firstTextOnScreen(page))).not.toBe("");

  // Close the Book, then reopen it at the same Reading position.
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page).toHaveURL("/library");
  await page
    .getByRole("region", { name: "Continue reading" })
    .getByRole("link", { name: "Resume" })
    .click();
  await expect.poll(() => footerPage(page)).toBe(left);
  await expect.poll(() => firstTextOnScreen(page)).toBe(leftText);
  await expect.poll(() => readerLook(page)).toEqual({ theme: "night", fontSize: "24px" });

  // And after the app is started again, still offline.
  await page.reload();
  await expect.poll(() => footerPage(page)).toBe(left);
  await expect.poll(() => firstTextOnScreen(page)).toBe(leftText);

  expect(reachedForNetwork).toEqual([]);
});
