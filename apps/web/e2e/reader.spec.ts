import { expect, test, type Frame, type Page } from "@playwright/test";
import { readdirSync } from "node:fs";
import path from "node:path";
import { expectNoSeriousAxeIssues } from "./axe";
import { isWide, settled } from "./reader-layout";
import { mainAction, readFromDetail } from "./book-detail-page";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
const NUMBERED = path.join(FIXTURES, "synthetic/numbered-lines.epub");
const HOSTILE = path.join(FIXTURES, "synthetic/hostile.epub");

/** Reader width at which a Spread replaces a single Screen. */
const SPREAD_MIN_WIDTH = 1024;

async function importBook(page: Page, file: string) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();
  await (await chooser).setFiles(file);
  // Choosing files opens the import queue; go back once the Book is added.
  await page.getByRole("link", { name: "Go to library" }).click();
  await expect(page.getByRole("list", { name: "Books" }).getByRole("listitem")).toHaveCount(1);
}

async function openBook(page: Page, title: string) {
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await readFromDetail(page);
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(footer(page)).toContainText("Page ");
}

const footer = (page: Page) => page.getByRole("contentinfo");
const libraryLink = (page: Page) => page.getByRole("link", { name: "Library", exact: true });
const topBar = (page: Page) => page.getByRole("banner");
const readerArea = (page: Page) => page.getByRole("main");

/** The iframe holding the Book's current section. */
async function bookFrame(page: Page): Promise<Frame> {
  const current = () => page.frames().findLast((frame) => frame.url().startsWith("blob:"));
  await expect.poll(() => current() !== undefined).toBe(true);
  const frame = current();
  if (!frame) throw new Error("No book frame");
  return frame;
}

/**
 * Numbers of the numbered-lines fixture's lines that are on screen, with the
 * page x of each, in reading order. Empty while a section is being swapped in.
 */
async function visibleLines(page: Page): Promise<{ n: number; x: number }[]> {
  try {
    const area = await readerArea(page).boundingBox();
    const frame = await bookFrame(page);
    const frameBox = await (await frame.frameElement()).boundingBox();
    if (!area || !frameBox) return [];
    const lines = await frame.evaluate(() =>
      [...document.querySelectorAll("p[id^='line-']")].map((p) => {
        const rect = p.getBoundingClientRect();
        return { n: Number(p.id.slice("line-".length)), left: rect.left, right: rect.right };
      }),
    );
    return lines
      .map(({ n, left, right }) => ({ n, x: frameBox.x + (left + right) / 2 }))
      .filter(({ x }) => x > area.x && x < area.x + area.width);
  } catch {
    // The frame was detached by a section change.
    return [];
  }
}

async function firstVisibleLine(page: Page): Promise<number> {
  const seen = { line: 0 };
  await expect
    .poll(async () => {
      seen.line = (await visibleLines(page))[0]?.n ?? 0;
      return seen.line;
    })
    .toBeGreaterThan(0);
  return seen.line;
}

/** Wait until the Screen's first line differs from `before`, and return it. */
async function lineAfterTurn(page: Page, before: number): Promise<number> {
  const seen = { line: 0 };
  await expect
    .poll(async () => {
      seen.line = (await visibleLines(page))[0]?.n ?? 0;
      return seen.line > 0 && seen.line !== before;
    })
    .toBe(true);
  return seen.line;
}

/** How many columns of text are on screen: 2 for a Spread, 1 for a single Screen. */
async function columnsOnScreen(page: Page): Promise<number> {
  const xs = (await visibleLines(page)).map(({ x }) => Math.round(x / 10));
  return new Set(xs).size;
}

function isSpread(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) >= SPREAD_MIN_WIDTH;
}

test("clicking a Book opens it at its first Screen with the reader chrome", async ({ page }) => {
  await importBook(page, TIME_MACHINE);

  await openBook(page, "The Time Machine");

  await expect(footer(page)).toContainText("Page 1 of 178");
  await expect(footer(page)).toContainText("1 of 1 in chapter");
  await expect(footer(page)).toContainText("0% of book");
  await expect(libraryLink(page)).toBeVisible();
  await expect(topBar(page)).toContainText("The Time Machine");
  await expect(topBar(page)).toContainText("H. G. Wells");
  await expect(page.getByRole("button", { name: "Contents" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Text and theme" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Search in book" })).toBeVisible();
  await expect(page.getByRole("button", { name: /highlight|sound/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /search|highlight|sound/i })).toHaveCount(0);
});

test("the Library link returns to the shelf", async ({ page }) => {
  await importBook(page, TIME_MACHINE);
  await openBook(page, "The Time Machine");

  await libraryLink(page).click();

  await expect(page).toHaveURL("/library");
  await expect(page.getByRole("list", { name: "Books" })).toBeVisible();
});

test("arrow keys turn to the next and previous Screen", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const first = await firstVisibleLine(page);
  expect(first).toBe(1);

  await page.keyboard.press("ArrowRight");
  const second = await lineAfterTurn(page, first);
  expect(second).toBeGreaterThan(first);

  await page.keyboard.press("ArrowLeft");
  expect(await lineAfterTurn(page, second)).toBe(first);
});

test("the Previous screen and Next screen buttons turn Screens", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const nextButton = page.getByRole("button", { name: "Next screen" });
  const previousButton = page.getByRole("button", { name: "Previous screen" });
  const first = await firstVisibleLine(page);
  if (isWide(page)) {
    // Round buttons beside the page, not over the Book's text.
    const next = await nextButton.boundingBox();
    const previous = await previousButton.boundingBox();
    if (!next || !previous) throw new Error("No turn buttons");
    for (const { x } of await visibleLines(page)) {
      expect(x).toBeGreaterThan(previous.x + previous.width);
      expect(x).toBeLessThan(next.x);
    }
  }

  await nextButton.click();
  const second = await lineAfterTurn(page, first);
  expect(second).toBeGreaterThan(first);

  await previousButton.click();
  expect(await lineAfterTurn(page, second)).toBe(first);
});

test("the right third turns forward, the left third back", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const area = await readerArea(page).boundingBox();
  if (!area) throw new Error("No reader area");
  const y = area.y + area.height / 2;
  const first = await firstVisibleLine(page);

  await page.mouse.click(area.x + area.width * 0.9, y);
  const second = await lineAfterTurn(page, first);
  expect(second).toBeGreaterThan(first);

  await page.mouse.click(area.x + area.width * 0.1, y);
  expect(await lineAfterTurn(page, second)).toBe(first);
});

test("swiping with a touch turns Screens", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const area = await readerArea(page).boundingBox();
  if (!area) throw new Error("No reader area");
  const y = area.y + area.height / 2;
  // Playwright's touchscreen only taps, so the swipe's pointer events are sent
  // to the overlay over the Book, where the reader takes its input (ADR-0003).
  const overlay = page.getByRole("button", { name: "Hide reader controls" });
  const swipe = async (from: number, to: number) => {
    const touch = { pointerType: "touch", pointerId: 3, isPrimary: true, bubbles: true };
    const at = (fraction: number) => ({ clientX: area.x + area.width * fraction, clientY: y });
    await overlay.dispatchEvent("pointerdown", { ...touch, ...at(from) });
    await overlay.dispatchEvent("pointermove", { ...touch, ...at((from + to) / 2) });
    await overlay.dispatchEvent("pointerup", { ...touch, ...at(to) });
  };
  const first = await firstVisibleLine(page);

  // Right to left goes forward, even when the swipe starts and ends in the centre.
  await swipe(0.6, 0.4);
  const second = await lineAfterTurn(page, first);
  expect(second).toBeGreaterThan(first);

  await swipe(0.2, 0.8);
  expect(await lineAfterTurn(page, second)).toBe(first);
});

test("tapping the centre hides and shows the top bar and footer", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const first = await firstVisibleLine(page);
  const tapCentre = async () => {
    const area = await readerArea(page).boundingBox();
    if (!area) throw new Error("No reader area");
    await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
  };

  await tapCentre();
  await expect(libraryLink(page)).toBeHidden();
  await expect(footer(page)).toBeHidden();
  await expect.poll(() => firstVisibleLine(page)).toBe(first);

  await tapCentre();
  await expect(libraryLink(page)).toBeVisible();
  await expect(footer(page)).toContainText("Page 1 of 24");
  await expect.poll(() => firstVisibleLine(page)).toBe(first);
});

test("shows a Spread at 1,024 px and wider, a single Screen below", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");

  await expect.poll(() => columnsOnScreen(page)).toBe(isSpread(page) ? 2 : 1);
});

test("resizing across the Spread threshold keeps the same text in view", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  let line = await firstVisibleLine(page);
  for (let turn = 0; turn < 3; turn++) {
    await page.keyboard.press("ArrowRight");
    line = await lineAfterTurn(page, line);
  }
  expect(await columnsOnScreen(page)).toBe(2);

  await page.setViewportSize({ width: 900, height: 900 });
  await expect.poll(() => columnsOnScreen(page)).toBe(1);
  expect((await visibleLines(page)).map(({ n }) => n)).toContain(line);

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => columnsOnScreen(page)).toBe(2);
  expect((await visibleLines(page)).map(({ n }) => n)).toContain(line);
});

test("the footer counts Pages from the Book's positions", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  // 24,219 counted characters (ADR-0002), so 24 Pages; chapter 2's heading is
  // character 8,002, on Page 8, so chapter 1 runs over Pages 1–7.
  await expect(footer(page)).toContainText("Page 1 of 24");
  await expect(footer(page)).toContainText("1 of 7 in chapter");
  await expect(footer(page)).toContainText("0% of book");

  let line = await firstVisibleLine(page);
  let pageNumber = 1;
  while (pageNumber === 1) {
    await page.keyboard.press("ArrowRight");
    line = await lineAfterTurn(page, line);
    pageNumber = Number(/Page (\d+) of 24/.exec((await footer(page).textContent()) ?? "")?.[1]);
  }

  expect(pageNumber).toBeLessThanOrEqual(7);
  await expect(footer(page)).toContainText(`${pageNumber} of 7 in chapter`);
  await expect(footer(page)).toContainText(`${Math.round(((pageNumber - 1) / 23) * 100)}% of book`);
});

test("Page turns are announced to screen readers", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const announcer = page.getByRole("status").filter({ hasText: /Page \d+ of 24/ });
  await expect(announcer).toHaveText(/Page 1 of 24/);

  let line = await firstVisibleLine(page);
  for (let turn = 0; turn < 6; turn++) {
    await page.keyboard.press("ArrowRight");
    line = await lineAfterTurn(page, line);
  }

  await expect(announcer).toHaveText(/Page [2-9] of 24/);
});

test("the reader has no serious accessibility issues in any theme", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");

  for (const theme of ["Day", "Paper", "Night"]) {
    await page.getByRole("button", { name: "Text and theme" }).click();
    const theTheme = page
      .getByRole("group", { name: "Theme" })
      .getByRole("radio", { name: theme, exact: true });
    await theTheme.check();
    await expect(theTheme).toBeChecked();
    await page.getByRole("button", { name: "Close text and theme" }).click();

    await expectNoSeriousAxeIssues(page);
    await page.getByRole("button", { name: "Contents" }).click();
    const contents = page.getByRole("dialog", { name: "Contents" });
    await expect(contents).toBeVisible();
    // Checked once the sheet has finished rising in, not halfway faded.
    await settled(contents);
    await expectNoSeriousAxeIssues(page);
    await page.getByRole("button", { name: "Close contents" }).click();
  }
});

test("book content runs no script and makes no network request", async ({ page }) => {
  // Every remote request the content attempts, and those that reached the network.
  const attempted: string[] = [];
  const reachedNetwork: string[] = [];
  const blockedByPolicy: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("margin.test")) attempted.push(request.url());
  });
  page.on("requestfailed", (request) => {
    if (request.url().includes("margin.test") && request.failure()?.errorText === "csp") {
      blockedByPolicy.push(request.url());
    }
  });
  await page.route("**/*.margin.test/**", async (route) => {
    reachedNetwork.push(route.request().url());
    await route.abort();
  });
  await importBook(page, HOSTILE);

  await openBook(page, "A Hostile Book");
  const frame = await bookFrame(page);
  await expect(frame.getByText("This chapter tries to run script")).toBeAttached();
  // Give anything that slipped through time to run.
  await page.waitForTimeout(500);

  expect(attempted).toContain("https://remote.margin.test/pixel.png");
  expect(blockedByPolicy.toSorted()).toEqual(attempted.toSorted());
  expect(reachedNetwork).toEqual([]);
  await expect(page).toHaveTitle("Margin");
  expect(await page.evaluate(() => document.documentElement.dataset["pwned"])).toBeUndefined();
});

test("a Book whose file is gone shows why and offers Back to library", async ({ page }) => {
  await importBook(page, TIME_MACHINE);
  // The browser cleared the Book's file from this Device's storage.
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    for await (const name of root.keys()) await root.removeEntry(name, { recursive: true });
  });

  await page.getByRole("link", { name: /The Time Machine/ }).click();
  await readFromDetail(page);

  await expect(
    page.getByRole("heading", { name: "The Time Machine can’t be opened" }),
  ).toBeVisible();
  await expect(page.getByText("Its file is no longer on this device")).toBeVisible();
  await expectNoSeriousAxeIssues(page);
  await page.getByRole("link", { name: "Back to library" }).click();
  await expect(page).toHaveURL("/library");
});

test("a Book whose file won't render shows it is damaged", async ({ page }) => {
  await importBook(page, TIME_MACHINE);
  // The Book's stored file was corrupted on this Device.
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    for await (const dir of root.values()) {
      if (dir.kind !== "directory") continue;
      for await (const file of dir.values()) {
        if (file.kind !== "file" || !file.name.endsWith(".epub")) continue;
        const writable = await file.createWritable();
        await writable.write("this is not an EPUB");
        await writable.close();
      }
    }
  });

  await page.getByRole("link", { name: /The Time Machine/ }).click();
  await readFromDetail(page);

  await expect(
    page.getByRole("heading", { name: "The Time Machine can’t be opened" }),
  ).toBeVisible();
  await expect(page.getByText("Its file is damaged")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove from library" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to library" })).toBeVisible();
});

test("an unknown Book shows the book-error state", async ({ page }) => {
  await page.goto("/read/no-such-book");

  await expect(page.getByRole("heading", { name: "Margin can’t open this book" })).toBeVisible();
  await expect(page.getByText("It isn’t in your library")).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to library" })).toBeVisible();
});

// NFR-02 over the whole real fixture set, the 1 MB Conrad included.
for (const fixture of readdirSync(FIXTURES).filter((name) => name.endsWith(".epub"))) {
  test(`${fixture} opens to its first Screen within a second (NFR-02)`, async ({ page }) => {
    await importBook(page, path.join(FIXTURES, fixture));

    await page.getByRole("list", { name: "Books" }).getByRole("link").first().click();
    await expect(mainAction(page)).toBeVisible();

    const started = Date.now();
    await readFromDetail(page);
    await expect(footer(page)).toContainText("Page 1 of");
    await bookFrame(page);

    expect(Date.now() - started).toBeLessThanOrEqual(1000);
  });
}

test("Page turns inside a chapter keep to 60 fps (NFR-03)", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");

  // Record every frame's length while turning back and forth inside chapter 1.
  await page.evaluate(() => {
    const lengths: number[] = [];
    let last = performance.now();
    const tick = (now: number) => {
      lengths.push(now - last);
      last = now;
      if (lengths.length < 10_000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    Object.assign(window, { frameLengths: lengths });
  });
  for (let turn = 0; turn < 10; turn++) {
    await page.keyboard.press(turn % 2 === 0 ? "ArrowRight" : "ArrowLeft");
    await page.waitForTimeout(50);
  }
  const frames = await page.evaluate(() =>
    "frameLengths" in window && Array.isArray(window.frameLengths)
      ? window.frameLengths.slice(1).map(Number)
      : [],
  );

  const sorted = frames.toSorted((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? Infinity;
  expect(median).toBeLessThan(1000 / 60 + 1);
  expect(sorted.at(-1)).toBeLessThan(50);
});
