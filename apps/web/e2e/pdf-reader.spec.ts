import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { isDesktop } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import { mainAction } from "./book-detail-page";
import { importAndOpen, importBooks, openBook, openDetail, NUMBERED } from "./library";
import { distance, dominant, pixelsIn, type Rgb, type ViewportBox } from "./pixels";
import { footer, footerPage, turnPage } from "./reader-page";
import { settled } from "./reader-layout";
import { choose, THEMES } from "./reading-controls";

const PDFS = path.resolve(import.meta.dirname, "../../../fixtures/pdf");
/** 15 Pages; Page 1 is a dark green title page. */
const TEXT_PDF = path.join(PDFS, "text-with-outline.pdf");
/** 4 Pages, 2 of them only a picture. */
const PARTLY_SCANNED_PDF = path.join(PDFS, "partly-scanned.pdf");

/** Its text is readable only through one of pdf.js's character maps. */
const JAPANESE_PDF = path.join(PDFS, "synthetic/japanese.pdf");

const pageFrame = (page: Page) => page.getByTestId("page-frame");
const sheets = (page: Page) => pageFrame(page).locator("[data-page]");

/** The Pages showing, by number. */
function shownPages(page: Page): Promise<string[]> {
  return sheets(page).evaluateAll((all) =>
    all.flatMap((sheet) => (sheet instanceof HTMLElement ? [sheet.dataset["page"] ?? ""] : [])),
  );
}

const expectPages = (page: Page, pages: number[]) =>
  expect.poll(() => shownPages(page)).toEqual(pages.map(String));

/** What is on the Screen holding a Page: that Page alone, or a Spread on a wide display. */
const screenOf = (page: Page, number: number) => {
  if (!isDesktop(page)) return [number];
  const left = number - ((number - 1) % 2);
  return [left, left + 1].filter((shown) => shown <= 15);
};

async function openTextAndTheme(page: Page) {
  await page.getByRole("button", { name: "Text and theme" }).click();
  const sheet = page.getByRole("dialog", { name: "Text and theme" });
  await expect(sheet).toBeVisible();
  await settled(sheet);
  return sheet;
}

test("opens fitted to the display, one Page a Screen or two as a Spread, with its footer", async ({
  page,
}) => {
  await importAndOpen(page, TEXT_PDF);

  await expect(footer(page)).toContainText("Page 1 of 15");
  await expect(footer(page)).toContainText("0% of book");
  await expectPages(page, screenOf(page, 1));
  const frame = await pageFrame(page).boundingBox();
  const canvases = await Promise.all(
    (await sheets(page).locator("canvas").all()).map((canvas) => canvas.boundingBox()),
  );
  const [first, second] = canvases;
  if (!frame || !first) throw new Error("Nothing shown");
  // As large as fits, in the shape of an A5 page.
  expect(first.width / first.height).toBeCloseTo(148 / 210, 2);
  const slot = frame.width / canvases.length;
  expect(Math.min(slot - first.width, frame.height - first.height)).toBeCloseTo(0, 0);
  // A Spread's Pages meet in the middle.
  if (second) expect(second.x).toBeCloseTo(first.x + first.width, 0);
  expect(canvases).toHaveLength(isDesktop(page) ? 2 : 1);
  await expect(sheets(page).first()).toContainText("Frankenstein");
});

test("turns by key, button, tap and swipe, and starts reading", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);
  const step = isDesktop(page) ? 2 : 1;

  await turnPage(page);
  await expectPages(page, screenOf(page, 1 + step));
  await page.keyboard.press("ArrowLeft");
  await expectPages(page, screenOf(page, 1));
  // Nothing before the first Screen.
  await page.keyboard.press("ArrowLeft");

  await page.getByRole("button", { name: "Next screen" }).first().click();
  await expectPages(page, screenOf(page, 1 + step));

  const frame = await pageFrame(page).boundingBox();
  if (!frame) throw new Error("No page frame");
  const y = frame.y + frame.height / 2;
  await page.mouse.click(frame.x + frame.width * 0.9, y);
  await expectPages(page, screenOf(page, 1 + 2 * step));
  await page.mouse.click(frame.x + frame.width * 0.1, y);
  await expectPages(page, screenOf(page, 1 + step));

  // As in reader.spec.ts: Playwright's touchscreen only taps.
  const overlay = page.getByRole("button", { name: "Hide reader controls" });
  const touch = { pointerType: "touch", pointerId: 3, isPrimary: true, bubbles: true, clientY: y };
  const at = (fraction: number) => ({ clientX: frame.x + frame.width * fraction });
  await overlay.dispatchEvent("pointerdown", { ...touch, ...at(0.6) });
  await overlay.dispatchEvent("pointermove", { ...touch, ...at(0.5) });
  await overlay.dispatchEvent("pointerup", { ...touch, ...at(0.4) });
  await expectPages(page, screenOf(page, 1 + 2 * step));
  await expect(footer(page)).toContainText(`Page ${1 + 2 * step} of 15`);

  await page.getByRole("link", { name: "Library", exact: true }).click();
  await openDetail(page);
  await expect(mainAction(page)).toHaveText("Continue reading");
});

test("turns with Fade, with None, and fades for Curl", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);
  const sheet = await openTextAndTheme(page);
  await choose(page, { setting: "Page turn", option: "Curl" });
  await expect(sheet).toContainText("In a PDF, Curl shows as Fade.");
  /** Turn the page, and say whether the Screen faded meanwhile. */
  const turnFades = () =>
    page.evaluate(async () => {
      const screen = document.querySelector("[data-page]")?.parentElement;
      if (!screen) throw new Error("Nothing shown");
      // The turn before may still be fading in.
      await Promise.all(screen.getAnimations().map((animation) => animation.finished));
      const shown = screen.textContent;
      let faded = false;
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }));
      while (screen.textContent === shown) {
        faded ||= screen.getAnimations().length > 0;
        await new Promise(requestAnimationFrame);
      }
      return faded;
    });

  for (const { option, fades } of [
    { option: "Curl", fades: true },
    { option: "Fade", fades: true },
    { option: "None", fades: false },
  ]) {
    await choose(page, { setting: "Page turn", option });
    expect(await turnFades(), option).toBe(fades);
  }
});

test("reopens at the same Page, and keeps it when the window changes", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);
  await turnPage(page);
  await turnPage(page);
  const at = await footerPage(page);
  expect(at).toBe(isDesktop(page) ? 5 : 3);

  await page.reload();
  await expect(footer(page)).toContainText(`Page ${at} of 15`);
  await expectPages(page, screenOf(page, at));

  const size = page.viewportSize();
  if (!size) throw new Error("No viewport");
  await page.setViewportSize({ width: isDesktop(page) ? 600 : 360, height: size.height });
  await expectPages(page, [at]);
  await page.setViewportSize(size);
  await expectPages(page, screenOf(page, at));

  await page.getByRole("link", { name: "Library", exact: true }).click();
  await openBook(page);
  await expect(footer(page)).toContainText(`Page ${at} of 15`);
});

test("offers Mark as finished on its last Screen, which nothing turns past", async ({ page }) => {
  await importAndOpen(page, PARTLY_SCANNED_PDF);
  while ((await page.getByRole("button", { name: "Mark as finished" }).count()) === 0) {
    await turnPage(page);
  }
  const at = await footerPage(page);
  expect(at).toBe(isDesktop(page) ? 3 : 4);

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => footerPage(page)).toBeLessThan(at);
});

test(
  "a Contents entry on Book detail opens the reader there",
  { tag: "@desktop" },
  async ({ page }) => {
    await importBooks(page, TEXT_PDF);
    await openDetail(page);

    await page.getByRole("link", { name: /^Letter 2/ }).click();

    await expect(footer(page)).toContainText("Page 5 of 15");
    await expect(footer(page)).toContainText("1 of 3 in chapter");
  },
);

test("hides the settings that do nothing in a PDF, and shows them in an EPUB", async ({ page }) => {
  await importBooks(page, [TEXT_PDF, NUMBERED]);
  const settings = ["Text size", "Typeface", "Line spacing", "Margins"];

  for (const { title, count } of [
    { title: "Numbered Lines", count: 1 },
    { title: "Frankenstein", count: 0 },
  ]) {
    await page.goto("/library");
    await openBook(page, title);
    const sheet = await openTextAndTheme(page);
    for (const name of settings)
      await expect(sheet.getByRole("group", { name })).toHaveCount(count);
    await expect(sheet.getByRole("group", { name: "Theme" })).toBeVisible();
    await expect(sheet.getByRole("group", { name: "Page turn" })).toBeVisible();
  }
});

/** The colours in a box of a Page, given as shares of it. */
async function pagePixels({
  page,
  number,
  box: { x, y, width, height },
}: {
  page: Page;
  number: number;
  box: ViewportBox;
}): Promise<Rgb[]> {
  const canvas = await pageFrame(page).locator(`[data-page="${number}"] canvas`).boundingBox();
  if (!canvas) throw new Error(`Page ${number} isn't shown`);
  return pixelsIn(page, {
    x: canvas.x + x * canvas.width,
    y: canvas.y + y * canvas.height,
    width: width * canvas.width,
    height: height * canvas.height,
  });
}

async function chooseTheme(page: Page, theme: keyof typeof THEMES) {
  const sheet = await openTextAndTheme(page);
  await choose(page, { setting: "Theme", option: theme });
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
}

const WHITE = { r: 255, g: 255, b: 255 };
const BLACK = { r: 0, g: 0, b: 0 };

test("Day and Paper tint around the page; Night inverts it but not its images", async ({
  page,
}) => {
  await importAndOpen(page, PARTLY_SCANNED_PDF);
  const frame = await pageFrame(page).boundingBox();
  if (!frame) throw new Error("No page frame");
  // Beside the Pages on a desktop window, above the one on a phone.
  const around = { x: frame.x + 8, y: frame.y + 8, width: 8, height: 8 };
  // All of a Page but the foot, which Mark as finished covers on the last Screen.
  const box = { x: 0.05, y: 0.05, width: 0.9, height: 0.8 };
  const text = () => pagePixels({ page, number: 1, box });
  const picture = () => pagePixels({ page, number: 3, box });
  const themeColour = (theme: keyof typeof THEMES): Rgb => {
    const [r = 0, g = 0, b = 0] = (THEMES[theme].background.match(/\d+/g) ?? []).map(Number);
    return { r, g, b };
  };

  for (const theme of ["Day", "Paper"] as const) {
    await chooseTheme(page, theme);
    expect(distance(dominant(await pixelsIn(page, around)), themeColour(theme))).toBeLessThan(3);
    expect(dominant(await text())).toEqual(WHITE);
  }
  const printed = await text();
  expect(printed.some((colour) => distance(colour, BLACK) < 60)).toBe(true);

  await chooseTheme(page, "Night");
  expect(distance(dominant(await pixelsIn(page, around)), themeColour("Night"))).toBeLessThan(3);
  const inverted = await text();
  expect(dominant(inverted)).toEqual(BLACK);
  expect(inverted.some((colour) => distance(colour, WHITE) < 60)).toBe(true);

  // Page 3 is only a picture, drawn while Night was already on.
  await page.keyboard.press("ArrowRight");
  if (!isDesktop(page)) await page.keyboard.press("ArrowRight");
  await expect(footer(page)).toContainText("Page 3 of 4");
  const atNight = await picture();
  expect(distance(dominant(atNight), WHITE)).toBeLessThan(10);

  await chooseTheme(page, "Day");
  const byDay = await picture();
  const changed = byDay.filter((colour, index) => {
    const night = atNight[index];
    return !night || distance(colour, night) > 2;
  });
  expect(changed).toHaveLength(0);
  await page.keyboard.press("ArrowLeft");
  if (!isDesktop(page)) await page.keyboard.press("ArrowLeft");
  await expect(footer(page)).toContainText("Page 1 of 4");
  expect(dominant(await text())).toEqual(WHITE);
});

test("has no serious axe issues, in Day and Night, with Text and theme open", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);
  await turnPage(page);
  for (const theme of ["Day", "Night"] as const) {
    await chooseTheme(page, theme);
    await expectNoSeriousAxeIssues(page);
  }
  await openTextAndTheme(page);
  await expectNoSeriousAxeIssues(page);
});

test.describe("when the PDF engine can't be loaded", () => {
  // Off, or it would serve the engine it kept.
  test.use({ serviceWorkers: "block" });

  test("says to reload, rather than call the file damaged", async ({ page }) => {
    await importAndOpen(page, TEXT_PDF);
    await page.route(/\/assets\/pdf-engine/, (route) => route.abort());

    await page.reload();

    await expect(page.getByRole("alert")).toContainText(
      "Margin couldn’t load what it needs to show this Book. Check your connection, then reload Margin.",
    );
    await expectNoSeriousAxeIssues(page);

    await page.unroute(/\/assets\/pdf-engine/);
    await page.getByRole("button", { name: "Reload Margin" }).click();
    await expect(footer(page)).toContainText("Page 1 of 15");
  });

  test("says to reload when a character map is gone, rather than leave text out", async ({
    page,
  }) => {
    await importAndOpen(page, JAPANESE_PDF);
    await page.route(/\.bcmap$/, (route) => route.fulfill({ status: 404 }));

    await page.reload();

    await expect(page.getByRole("alert")).toContainText("then reload Margin.");
    await expect(page.getByRole("button", { name: "Reload Margin" })).toBeVisible();
  });
});
