import { expect, test, type Frame, type Page } from "@playwright/test";
import path from "node:path";
import { expectNoSeriousAxeIssues } from "./axe";
import { contrast, distance, dominant, fromHex, pixelsIn, type ViewportBox } from "./pixels";
import { choose } from "./reading-controls";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const NUMBERED = path.join(FIXTURES, "synthetic/numbered-lines.epub");

const COLOURS = [
  { name: "Yellow", token: "--reader-hl-yellow" },
  { name: "Green", token: "--reader-hl-green" },
  { name: "Pink", token: "--reader-hl-pink" },
] as const;

async function importAndOpen(page: Page) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();
  await (await chooser).setFiles(NUMBERED);
  await page.getByRole("link", { name: "Go to library" }).click();
  const books = page.getByRole("list", { name: "Books" }).getByRole("listitem");
  await expect(books).toHaveCount(1);
  await books.getByRole("link").click();
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(page.getByRole("contentinfo")).toContainText("Page ");
}

const selectionBar = (page: Page) => page.getByRole("toolbar", { name: "Selected text" });
const highlightBar = (page: Page) => page.getByRole("toolbar", { name: "Highlight" });
const swatch = (bar: ReturnType<typeof selectionBar>, colour: string) =>
  bar.getByRole("button", { name: `${colour} highlight` });

/** The iframe holding the Book's current section. */
async function bookFrame(page: Page): Promise<Frame> {
  const current = () => page.frames().findLast((frame) => frame.url().startsWith("blob:"));
  await expect.poll(() => current() !== undefined).toBe(true);
  const frame = current();
  if (!frame) throw new Error("No book frame");
  return frame;
}

/** Where some words of a numbered line are on screen, in the page's viewport. */
async function wordsBox(
  page: Page,
  { line, words }: { line: number; words: string },
): Promise<ViewportBox> {
  const frame = await bookFrame(page);
  const frameBox = await (await frame.frameElement()).boundingBox();
  const box = await frame.evaluate(
    ({ line, words }) => {
      const text = document.getElementById(`line-${line}`)?.firstChild;
      const at = text?.textContent?.indexOf(words) ?? -1;
      if (!text || at < 0) return null;
      const range = document.createRange();
      range.setStart(text, at);
      range.setEnd(text, at + words.length);
      const rect = range.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    },
    { line, words },
  );
  if (!box || !frameBox) throw new Error(`No "${words}" on line ${line}`);
  return { ...box, x: box.x + frameBox.x, y: box.y + frameBox.y };
}

/** Drag the mouse over some words of a numbered line, from their first letter to their last. */
async function dragOver(page: Page, target: { line: number; words: string }) {
  const box = await wordsBox(page, target);
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 1, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, y, { steps: 4 });
  await page.mouse.move(box.x + box.width - 1, y, { steps: 4 });
  await page.mouse.up();
}

/** Highlight some words of a numbered line in a colour, and wait until it is saved. */
async function highlight(page: Page, target: { line: number; words: string; colour: string }) {
  await dragOver(page, target);
  await swatch(selectionBar(page), target.colour).click();
  await expect(swatch(highlightBar(page), target.colour)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(highlightBar(page)).toBeHidden();
}

/** Click the middle of some words of a numbered line. */
async function tap(page: Page, target: { line: number; words: string }) {
  const box = await wordsBox(page, target);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

interface Saved {
  colour: unknown;
  text: unknown;
  cfi: unknown;
}

/** The Highlights saved in the library, oldest first, read straight from its storage. */
async function savedHighlights(page: Page): Promise<Saved[]> {
  const records = await page.evaluate(
    () =>
      new Promise<(Saved & { createdAt: number })[]>((resolve, reject) => {
        const request = indexedDB.open("margin");
        request.onerror = () => reject(new Error("Couldn't open the library"));
        request.onsuccess = () => {
          const db = request.result;
          const all = db.transaction("highlights").objectStore("highlights").getAll();
          all.onerror = () => reject(new Error("Couldn't read Highlights"));
          all.onsuccess = () => {
            db.close();
            const records: unknown[] = all.result;
            resolve(
              records.map((record) =>
                typeof record === "object" && record !== null
                  ? {
                      colour: "colour" in record ? record.colour : null,
                      text: "text" in record ? record.text : null,
                      cfi: "cfi" in record ? record.cfi : null,
                      createdAt:
                        "createdAt" in record && typeof record.createdAt === "number"
                          ? record.createdAt
                          : 0,
                    }
                  : { colour: null, text: null, cfi: null, createdAt: 0 },
              ),
            );
          };
        };
      }),
  );
  return records
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(({ colour, text, cfi }) => ({ colour, text, cfi }));
}

/** A reader theme token's value, as the reader resolves it. */
function token(page: Page, name: string): Promise<string> {
  return page
    .locator("[data-reader-theme]")
    .first()
    .evaluate((el, name) => getComputedStyle(el).getPropertyValue(name).trim(), name);
}

/**
 * The colour mostly drawn behind some words, their letters left out: the
 * Highlight's fill, if one is drawn there, else the page.
 */
async function fillOver(page: Page, target: { line: number; words: string }) {
  const ink = fromHex(await token(page, "--reader-ink"));
  const pixels = await pixelsIn(page, await wordsBox(page, target));
  return dominant(pixels.filter((pixel) => distance(pixel, ink) > 60));
}

async function chooseTheme(page: Page, theme: string) {
  await page.getByRole("button", { name: "Text and theme" }).click();
  await choose(page, { setting: "Theme", option: theme });
  await page.getByRole("button", { name: "Close text and theme" }).click();
}

test.beforeEach(async ({ page }) => {
  await importAndOpen(page);
});

test("dragging over text selects it and picking a swatch saves a Highlight drawn over it", async ({
  page,
}) => {
  await dragOver(page, { line: 2, words: "quick brown fox" });

  const bar = selectionBar(page);
  await expect(bar).toBeVisible();
  for (const { name } of COLOURS) {
    await expect(swatch(bar, name)).toHaveAttribute("aria-pressed", "false");
  }
  await expect(bar.getByRole("button", { name: "Note" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Copy" })).toBeVisible();
  // The drag selects; it doesn't turn the Screen.
  await expect(page.getByRole("contentinfo")).toContainText("Page 1 of 24");

  await swatch(bar, "Green").click();

  await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(highlightBar(page)).toBeHidden();
  await expect
    .poll(() => savedHighlights(page))
    .toEqual([
      {
        colour: "GREEN",
        text: "quick brown fox",
        cfi: expect.stringMatching(/^epubcfi\(.*,.*,.*\)$/),
      },
    ]);
  const fill = fromHex(await token(page, "--reader-hl-green"));
  await expect
    .poll(async () => distance(await fillOver(page, { line: 2, words: "brown" }), fill))
    .toBeLessThan(3);
  await expect
    .poll(async () => distance(await fillOver(page, { line: 2, words: "lazy" }), fill))
    .toBeGreaterThan(10);
});

test("a selection stays on the Screen showing", async ({ page }) => {
  const start = await wordsBox(page, { line: 1, words: "Line 1" });
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("No viewport");
  await page.mouse.move(start.x + 1, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(viewport.width - 2, viewport.height - 2, { steps: 8 });
  await page.mouse.up();
  await swatch(selectionBar(page), "Yellow").click();
  await expect(highlightBar(page)).toBeVisible();

  const [saved] = await savedHighlights(page);
  const lines = [...String(saved?.text).matchAll(/Line (\d+)\./g)].map(([, n]) => Number(n));
  const frame = await bookFrame(page);
  const frameBox = await (await frame.frameElement()).boundingBox();
  const area = await page.getByRole("main").boundingBox();
  if (!frameBox || !area) throw new Error("No frame");
  const onScreen = await frame.evaluate(
    ({ left, right }) =>
      [...document.querySelectorAll("p[id^='line-']")].flatMap((p) => {
        const rect = p.getBoundingClientRect();
        const x = (rect.left + rect.right) / 2;
        return x > left && x < right ? [Number(p.id.slice("line-".length))] : [];
      }),
    { left: area.x - frameBox.x, right: area.x + area.width - frameBox.x },
  );
  expect(lines[0]).toBe(1);
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.at(-1)).toBe(onScreen.at(-1));
  // The drag never turned the Screen.
  await expect(page.getByRole("contentinfo")).toContainText("Page 1 of 24");
});

/**
 * Hold a touch on a word of a numbered line long enough to select it, then,
 * with `to`, drag it on to other words before lifting. Playwright's
 * touchscreen only taps, so the pointer events are sent to the overlay over
 * the Book, where the reader takes its input (ADR-0003).
 */
async function longPress(
  page: Page,
  { line, words, to }: { line: number; words: string; to?: string },
) {
  const centre = async (target: string) => {
    const box = await wordsBox(page, { line, words: target });
    return { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  };
  const overlay = page.getByRole("button", { name: "Hide reader controls" });
  const touch = { pointerType: "touch", pointerId: 7, isPrimary: true, bubbles: true };
  const start = await centre(words);
  const end = to === undefined ? start : await centre(to);

  await overlay.dispatchEvent("pointerdown", { ...touch, ...start });
  await page.waitForTimeout(700);
  if (to !== undefined) await overlay.dispatchEvent("pointermove", { ...touch, ...end });
  await overlay.dispatchEvent("pointerup", { ...touch, ...end });
  await overlay.dispatchEvent("click", { ...end, detail: 1, bubbles: true });
}

test("a long press selects the word under it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  await longPress(page, { line: 3, words: "brown" });

  await expect(selectionBar(page)).toBeVisible();
  await selectionBar(page).getByRole("button", { name: "Copy" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("brown");
  // Holding still neither turned the Screen nor hid the chrome.
  await expect(page.getByRole("contentinfo")).toContainText("Page 1 of 24");
  await expect(page.getByRole("link", { name: "Library", exact: true })).toBeVisible();
});

test("a drag after a long press extends the selection by whole words", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  await longPress(page, { line: 3, words: "brown", to: "jumps" });

  await selectionBar(page).getByRole("button", { name: "Copy" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("brown fox jumps");
  await expect(page.getByRole("contentinfo")).toContainText("Page 1 of 24");
});

test("Copy puts the plain text on the clipboard and says so", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await dragOver(page, { line: 4, words: "quick brown fox" });

  await selectionBar(page).getByRole("button", { name: "Copy" }).click();

  await expect(page.getByRole("status").filter({ hasText: "Copied to clipboard" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("quick brown fox");
  await expect(selectionBar(page)).toBeHidden();
});

test("tapping a Highlight opens it to change its colour or delete it", async ({ page }) => {
  await highlight(page, { line: 2, words: "quick brown fox", colour: "Yellow" });

  await tap(page, { line: 2, words: "brown" });
  const bar = highlightBar(page);
  await expect(swatch(bar, "Yellow")).toHaveAttribute("aria-pressed", "true");
  await swatch(bar, "Pink").click();
  await expect(swatch(bar, "Pink")).toHaveAttribute("aria-pressed", "true");
  await expect(swatch(bar, "Yellow")).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(async () => (await savedHighlights(page)).map((h) => h.colour))
    .toEqual(["PINK"]);
  await page.keyboard.press("Escape");
  await expect(bar).toBeHidden();
  const pink = fromHex(await token(page, "--reader-hl-pink"));
  await expect
    .poll(async () => distance(await fillOver(page, { line: 2, words: "brown" }), pink))
    .toBeLessThan(3);

  await tap(page, { line: 2, words: "brown" });
  await bar.getByRole("button", { name: "Delete" }).click();
  await expect(bar).toBeHidden();
  await expect.poll(() => savedHighlights(page)).toEqual([]);
  await expect
    .poll(async () => distance(await fillOver(page, { line: 2, words: "brown" }), pink))
    .toBeGreaterThan(10);
});

test("overlapping Highlights stay separate, and a tap where they overlap opens the newer", async ({
  page,
}) => {
  await highlight(page, { line: 2, words: "quick brown fox jumps", colour: "Yellow" });
  await highlight(page, { line: 2, words: "brown fox", colour: "Green" });

  expect((await savedHighlights(page)).map(({ text }) => text)).toEqual([
    "quick brown fox jumps",
    "brown fox",
  ]);
  const green = fromHex(await token(page, "--reader-hl-green"));
  const yellow = fromHex(await token(page, "--reader-hl-yellow"));
  expect(distance(await fillOver(page, { line: 2, words: "brown" }), green)).toBeLessThan(3);
  expect(distance(await fillOver(page, { line: 2, words: "quick" }), yellow)).toBeLessThan(3);

  await tap(page, { line: 2, words: "brown" });
  await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");

  await tap(page, { line: 2, words: "quick" });
  await expect(swatch(highlightBar(page), "Yellow")).toHaveAttribute("aria-pressed", "true");
});

test("a tap while a selection is shown clears it instead of turning", async ({ page }) => {
  await dragOver(page, { line: 2, words: "quick brown" });
  await expect(selectionBar(page)).toBeVisible();
  // The centre third of the page frame shows and hides the chrome; past it is the forward third.
  const centre = await page.getByRole("button", { name: "Hide reader controls" }).boundingBox();
  if (!centre) throw new Error("No turn zones");

  await page.mouse.click(centre.x + centre.width * 1.5, centre.y + centre.height * 0.9);

  await expect(selectionBar(page)).toBeHidden();
  await expect(page.getByRole("contentinfo")).toContainText("Page 1 of 24");
  await expect(page.getByRole("link", { name: "Library", exact: true })).toBeVisible();
});

test("Highlights are drawn at the same text after every Reading settings change, a reload and a reopen", async ({
  page,
}) => {
  await highlight(page, { line: 2, words: "quick brown fox", colour: "Green" });
  const green = fromHex(await token(page, "--reader-hl-green"));
  const greenOver = async (words: string) =>
    distance(await fillOver(page, { line: 2, words }), green);
  const expectDrawnAtItsText = async () => {
    await expect.poll(() => greenOver("brown")).toBeLessThan(3);
    await expect.poll(() => greenOver("lazy")).toBeGreaterThan(10);
  };

  // Theme is covered by the readability test below.
  for (const [setting, option] of [
    ["Text size", "24 px"],
    ["Typeface", "Atkinson Hyperlegible"],
    ["Line spacing", "Airy"],
    ["Margins", "Wide"],
    ["Page turn", "None"],
  ] as const) {
    await page.getByRole("button", { name: "Text and theme" }).click();
    await choose(page, { setting, option });
    await page.getByRole("button", { name: "Close text and theme" }).click();
    await expectDrawnAtItsText();
  }

  await page.reload();
  await expect(page.getByRole("contentinfo")).toContainText("Page ");
  await expectDrawnAtItsText();

  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("list", { name: "Books" }).getByRole("listitem").getByRole("link").click();
  await expect(page.getByRole("contentinfo")).toContainText("Page ");
  await expectDrawnAtItsText();
});

test("Highlights in every colour keep their text readable in Day, Paper and Night", async ({
  page,
}) => {
  const targets = COLOURS.map(({ name }, i) => ({ line: 2 + i, words: "brown fox", colour: name }));
  for (const target of targets) await highlight(page, target);

  for (const theme of ["Day", "Paper", "Night"]) {
    await chooseTheme(page, theme);
    const ink = fromHex(await token(page, "--reader-ink"));
    for (const [i, { token: fillToken }] of COLOURS.entries()) {
      const fill = fromHex(await token(page, fillToken));
      const target = targets[i];
      if (!target) throw new Error("No target");
      // The fill lies behind the words, and the letters keep the ink's colour over it.
      await expect
        .poll(async () => distance(await fillOver(page, target), fill), { message: theme })
        .toBeLessThan(3);
      const pixels = await pixelsIn(page, await wordsBox(page, target));
      expect(Math.min(...pixels.map((pixel) => distance(pixel, ink))), theme).toBeLessThan(24);
      expect(contrast(fill, ink), `${theme} ${fillToken}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("the popover has no serious accessibility issues in any theme", async ({ page }) => {
  await highlight(page, { line: 2, words: "quick brown fox", colour: "Pink" });

  for (const theme of ["Day", "Paper", "Night"]) {
    await chooseTheme(page, theme);
    await dragOver(page, { line: 3, words: "quick brown" });
    await expect(selectionBar(page)).toBeVisible();
    await expectNoSeriousAxeIssues(page);
    await page.keyboard.press("Escape");

    await tap(page, { line: 2, words: "brown" });
    await expect(highlightBar(page)).toBeVisible();
    await expectNoSeriousAxeIssues(page);
    await page.keyboard.press("Escape");
  }
});

test("works offline", async ({ page, context }) => {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("contentinfo")).toContainText("Page ");

  await highlight(page, { line: 2, words: "quick brown", colour: "Yellow" });

  expect((await savedHighlights(page)).map(({ text }) => text)).toEqual(["quick brown"]);
});
