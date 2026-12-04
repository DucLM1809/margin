import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Frame, type Locator, type Page } from "@playwright/test";
import path from "node:path";
import { expectNoSeriousAxeIssues } from "./axe";
import { TEXT_SIZES, choose, textSizeStepper } from "./reading-controls";
import { isWide, settled } from "./reader-layout";
import { readFromDetail } from "./book-detail-page";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
const NUMBERED = path.join(FIXTURES, "synthetic/numbered-lines.epub");
const STYLED = path.join(FIXTURES, "synthetic/styled-text.epub");

/** Reader theme page colours and text colours, from the design tokens (design canvas). */
const THEMES = {
  Day: { background: "rgb(255, 253, 248)", text: "rgb(26, 23, 20)" },
  Paper: { background: "rgb(245, 236, 218)", text: "rgb(42, 35, 26)" },
  Night: { background: "rgb(22, 38, 31)", text: "rgb(232, 223, 207)" },
} as const;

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
  await page
    .getByRole("list", { name: "Books" })
    .getByRole("listitem")
    .filter({ hasText: title })
    .getByRole("link")
    .click();
  await readFromDetail(page);
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(footer(page)).toContainText("Page ");
}

const footer = (page: Page) => page.getByRole("contentinfo");
const readerArea = (page: Page) => page.getByRole("main");
const sheet = (page: Page) => page.getByRole("dialog", { name: "Text and theme" });
const group = (page: Page, name: string) => page.getByRole("group", { name });
/**
 * Whether Settings sets its sample beside the controls: from Tailwind's xl
 * breakpoint, 1,280 px, as SettingsView lays it out.
 */
const sideBySide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1280;
/** Settings' sample: decorative, so one labelled image. */
const samplePage = (page: Page) => page.getByRole("img", { name: "Sample page" });

async function openSheet(page: Page) {
  await page.getByRole("button", { name: "Text and theme", exact: true }).click();
  await expect(sheet(page)).toBeVisible();
}

/** The iframe holding the Book's current section. */
async function bookFrame(page: Page): Promise<Frame> {
  const current = () => page.frames().findLast((frame) => frame.url().startsWith("blob:"));
  await expect.poll(() => current() !== undefined).toBe(true);
  const frame = current();
  if (!frame) throw new Error("No book frame");
  return frame;
}

/** How the Book's text is set right now, or null while a section is swapped in. */
async function textStyle(page: Page) {
  try {
    const frame = await bookFrame(page);
    return await frame.evaluate(() => {
      const paragraph = document.querySelector("body p") ?? document.body;
      const text = getComputedStyle(paragraph);
      return {
        fontSize: getComputedStyle(document.documentElement).fontSize,
        fontFamily: text.fontFamily,
        lineHeight:
          Math.round((parseFloat(text.lineHeight) / parseFloat(text.fontSize)) * 100) / 100,
        color: text.color,
      };
    });
  } catch {
    return null;
  }
}

/**
 * Numbers of the numbered-lines fixture's lines on screen, with each one's
 * left edge in page coordinates. Empty while a section is swapped in.
 */
async function visibleLines(page: Page): Promise<{ n: number; left: number }[]> {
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
      .map(({ n, left, right }) => ({
        n,
        left: frameBox.x + left,
        centre: frameBox.x + (left + right) / 2,
      }))
      .filter(({ centre }) => centre > area.x && centre < area.x + area.width)
      .map(({ n, left }) => ({ n, left }));
  } catch {
    return [];
  }
}

async function firstVisibleLine(page: Page): Promise<number> {
  const seen = { line: 0 };
  await expect
    .poll(async () => (seen.line = (await visibleLines(page))[0]?.n ?? 0))
    .toBeGreaterThan(0);
  return seen.line;
}

/** Turn forward one Screen and wait for it to show. */
async function turnForward(page: Page) {
  const before = await firstVisibleLine(page);
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await visibleLines(page))[0]?.n ?? before).not.toBe(before);
}

/** The page the Book is laid out on: inside the backdrop's padding and turn buttons when wide. */
const bookPage = (page: Page) => page.locator("foliate-paginator");

/** Space between the page's left edge and the text on its first Screen. */
async function textInset(page: Page): Promise<number> {
  const area = await bookPage(page).boundingBox();
  const lefts = (await visibleLines(page)).map(({ left }) => left);
  if (!area || lefts.length === 0) return Number.NaN;
  return Math.round(Math.min(...lefts) - area.x);
}

/** WCAG contrast ratio of two `rgb(r, g, b)` colours. */
function contrast(a: string, b: string): number {
  const luminance = (colour: string) => {
    const [r = 0, g = 0, bl = 0] = (colour.match(/\d+(\.\d+)?/g) ?? []).map(Number);
    const channel = (c: number) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(bl);
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

/** The colour painted behind the Book's text: the nearest background around its frame. */
async function readerBackground(page: Page): Promise<string> {
  try {
    const frame = await (await bookFrame(page)).frameElement();
    return await frame.evaluate((element) => {
      // Up through foliate-js's shadow root too.
      const up = (at: Node): Element | null => {
        const root = at.getRootNode();
        return at.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
      };
      for (let at = up(element); at; at = up(at)) {
        const colour = getComputedStyle(at).backgroundColor;
        if (colour !== "rgba(0, 0, 0, 0)") return colour;
      }
      return "";
    });
  } catch {
    // The frame was detached by a section change.
    return "";
  }
}

test("every control in the Text & theme sheet applies while the sheet is open", async ({
  page,
}) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  await openSheet(page);

  // Defaults.
  await expect(textSizeStepper(page).value).toHaveText("18 px");
  await expect(group(page, "Theme").getByRole("radio", { name: "Paper" })).toBeChecked();
  await expect.poll(async () => (await textStyle(page))?.fontSize).toBe("18px");
  await expect.poll(async () => (await textStyle(page))?.lineHeight).toBe(1.6);
  await expect.poll(() => textInset(page)).toBe(26);

  for (const size of TEXT_SIZES) {
    await choose(page, { setting: "Text size", option: `${size} px` });
    await expect.poll(async () => (await textStyle(page))?.fontSize).toBe(`${size}px`);
  }

  for (const [option, face] of [
    ["Source Serif", "Source Serif 4"],
    ["Atkinson Hyperlegible", "Atkinson Hyperlegible"],
    ["Literata", "Literata"],
  ] as const) {
    await choose(page, { setting: "Typeface", option });
    await expect
      .poll(async () => (await textStyle(page))?.fontFamily)
      .toMatch(new RegExp(`^"?${face}`));
  }

  for (const [option, lineHeight] of [
    ["Compact", 1.42],
    ["Airy", 1.85],
    ["Normal", 1.6],
  ] as const) {
    await choose(page, { setting: "Line spacing", option });
    await expect.poll(async () => (await textStyle(page))?.lineHeight).toBe(lineHeight);
  }

  for (const [option, inset] of [
    ["Narrow", 16],
    ["Wide", 40],
    ["Normal", 26],
  ] as const) {
    await choose(page, { setting: "Margins", option });
    await expect.poll(() => textInset(page)).toBe(inset);
  }

  for (const theme of ["Day", "Night", "Paper"] as const) {
    await choose(page, { setting: "Theme", option: theme });
    await expect.poll(() => readerBackground(page)).toBe(THEMES[theme].background);
    await expect.poll(async () => (await textStyle(page))?.color).toBe(THEMES[theme].text);
  }

  await choose(page, { setting: "Page turn", option: "None" });
  await choose(page, { setting: "Page turn", option: "Fade" });
  await expect(sheet(page)).toBeVisible();
});

test("the Text & theme sheet closes with Close, Escape or its toggle", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const toggle = page.getByRole("button", { name: "Text and theme", exact: true });

  await openSheet(page);
  await page.getByRole("button", { name: "Close text and theme" }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(toggle).toBeFocused();

  await openSheet(page);
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toBeHidden();
  await expect(toggle).toBeFocused();

  await openSheet(page);
  await toggle.click();
  await expect(sheet(page)).toBeHidden();
  await expect(toggle).toBeFocused();
});

test("hiding the reader controls closes the Text & theme popover", async ({ page }) => {
  // Below the wide layout the bottom sheet covers the centre of the page.
  test.skip(!isWide(page), "a popover only on wide windows");
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  await openSheet(page);

  await page.getByRole("button", { name: "Hide reader controls" }).click();
  await expect(sheet(page)).toBeHidden();
  await page.getByRole("button", { name: "Show reader controls" }).click();

  await expect(page.getByRole("banner")).toBeVisible();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Text and theme", exact: true })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

test("Text & theme is a popover under Aa on a wide window, a bottom sheet on a narrow one", async ({
  page,
}) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const toggle = page.getByRole("button", { name: "Text and theme", exact: true });
  const before = await readerArea(page).boundingBox();

  await openSheet(page);
  await settled(sheet(page));

  const viewport = page.viewportSize();
  const box = await sheet(page).boundingBox();
  const aa = await toggle.boundingBox();
  if (!viewport || !box || !aa || !before) throw new Error("Reader not laid out");
  // Either way it floats over the Book: the page keeps its size.
  expect(await readerArea(page).boundingBox()).toEqual(before);
  if (isWide(page)) {
    expect(Math.round(box.width)).toBe(330);
    expect(box.y).toBeGreaterThanOrEqual(aa.y + aa.height);
    expect(Math.abs(box.x + box.width - (aa.x + aa.width))).toBeLessThanOrEqual(1);
    expect(Math.round(box.y + box.height)).toBeLessThan(viewport.height);
    // Paper (the default theme) sheet colour.
    await expect(sheet(page)).toHaveCSS("background-color", "rgb(247, 240, 226)");
    await expect(sheet(page)).not.toHaveCSS("box-shadow", "none");
  } else {
    expect(Math.round(box.y + box.height)).toBe(viewport.height);
  }
});

test("the Screen keeps the Reading position as the text reflows, and Page labels stay", async ({
  page,
}) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  for (let turn = 0; turn < 3; turn++) await turnForward(page);
  const line = await firstVisibleLine(page);
  const labels = await footer(page).textContent();
  await openSheet(page);

  for (const [setting, option] of [
    ["Text size", "24 px"],
    ["Text size", "15 px"],
    ["Typeface", "Atkinson Hyperlegible"],
    ["Line spacing", "Airy"],
    ["Line spacing", "Compact"],
    ["Margins", "Wide"],
    ["Margins", "Narrow"],
    ["Theme", "Night"],
  ] as const) {
    await choose(page, { setting, option });
    await expect
      .poll(async () => (await visibleLines(page)).map(({ n }) => n), {
        message: `line ${line} on screen after ${setting}: ${option}`,
      })
      .toContain(line);
  }

  // Back to the settings it started with: the same Screen and the same labels.
  for (const [setting, option] of [
    ["Text size", "18 px"],
    ["Typeface", "Literata"],
    ["Line spacing", "Normal"],
    ["Margins", "Normal"],
    ["Theme", "Paper"],
  ] as const) {
    await choose(page, { setting, option });
  }
  await expect.poll(() => firstVisibleLine(page)).toBe(line);
  await expect(footer(page)).toHaveText(labels ?? "");
});

for (const change of [
  { setting: "Text size", option: "24 px" },
  { setting: "Margins", option: "Wide" },
] as const) {
  test(`re-paginating the chapter after a ${change.setting} change takes at most 300 ms (NFR-04)`, async ({
    page,
  }) => {
    await importBook(page, NUMBERED);
    await openBook(page, "Numbered Lines");
    await turnForward(page);
    const line = await firstVisibleLine(page);
    await openSheet(page);
    // One step short of 24 px, so the timed click is a single step up.
    if (change.setting === "Text size")
      await choose(page, { setting: "Text size", option: "22 px" });
    // Warm up: the first use of a typeface fetches its files once.
    await choose(page, { setting: "Typeface", option: "Atkinson Hyperlegible" });
    await choose(page, { setting: "Typeface", option: "Literata" });
    await expect.poll(async () => (await visibleLines(page)).map(({ n }) => n)).toContain(line);

    const frameElement = await (await bookFrame(page)).frameElement();
    // Timed inside the page (the Book's frame runs no script of its own): from
    // the click until the text is laid out anew (24px type, or the leftmost
    // text 40px in) with the Reading position's line back on screen.
    const elapsed = await page.evaluate(
      async ({ frame, target, option }) => {
        // A text size steps up with Larger text; the others are radios named by their label.
        const input =
          option === "24 px"
            ? document.querySelector<HTMLElement>('button[aria-label="Larger text"]')
            : [...document.querySelectorAll("fieldset label")]
                .find((label) => label.textContent?.trim() === option)
                ?.querySelector("input");
        const main = document.querySelector("foliate-paginator");
        const iframe = frame instanceof HTMLIFrameElement ? frame : null;
        const doc = iframe?.contentDocument;
        const line = doc?.getElementById(`line-${target}`);
        if (!input || !main || !iframe || !doc || !line) throw new Error("Reader not found");
        const area = () => main.getBoundingClientRect();
        const xOf = (element: Element) => {
          const rect = element.getBoundingClientRect();
          return iframe.getBoundingClientRect().left + rect.left;
        };
        const onScreen = () => {
          const x = xOf(line) + line.getBoundingClientRect().width / 2;
          return x > area().left && x < area().right;
        };
        const laidOut = () => {
          if (option === "24 px") {
            return getComputedStyle(doc.documentElement).fontSize === "24px";
          }
          const lefts = [...doc.querySelectorAll("p[id^='line-']")]
            .map(xOf)
            .filter((x) => x >= area().left && x < area().right);
          return Math.round(Math.min(...lefts) - area().left) === 40;
        };
        const start = performance.now();
        input.click();
        for (;;) {
          await new Promise(requestAnimationFrame);
          if (laidOut() && onScreen()) return performance.now() - start;
          if (performance.now() - start > 5000) return Number.POSITIVE_INFINITY;
        }
      },
      { frame: frameElement, target: line, option: change.option },
    );

    expect(elapsed).toBeLessThanOrEqual(300);
  });
}

for (const width of [900, 1700]) {
  test(`margins are exact at ${width}px wide, however long the lines get`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await importBook(page, NUMBERED);
    await openBook(page, "Numbered Lines");
    await openSheet(page);

    for (const [option, inset] of [
      ["Narrow", 16],
      ["Wide", 40],
      ["Normal", 26],
    ] as const) {
      await choose(page, { setting: "Margins", option });
      await expect.poll(() => textInset(page)).toBe(inset);
    }
  });
}

// One set of Reading settings, not one per Book: the library stores them
// apart from any Book (core tests). Until a second Book can be added from a
// non-empty shelf, this checks they survive a reload and reopening the Book.
test("Reading settings persist across reloads and reopening", async ({ page }) => {
  await importBook(page, TIME_MACHINE);
  await openBook(page, "The Time Machine");
  await openSheet(page);
  await choose(page, { setting: "Text size", option: "22 px" });
  await choose(page, { setting: "Theme", option: "Night" });
  await choose(page, { setting: "Typeface", option: "Source Serif" });
  await expect.poll(async () => (await textStyle(page))?.fontFamily).toMatch(/^"?Source Serif 4/);

  await page.reload();
  await expect(footer(page)).toContainText("Page ");
  await expect.poll(async () => (await textStyle(page))?.fontSize).toBe("22px");

  await page.getByRole("link", { name: "Library", exact: true }).click();
  await openBook(page, "The Time Machine");
  await expect.poll(async () => (await textStyle(page))?.fontSize).toBe("22px");
  await expect.poll(async () => (await textStyle(page))?.fontFamily).toMatch(/^"?Source Serif 4/);
  await expect.poll(() => readerBackground(page)).toBe(THEMES.Night.background);
  await openSheet(page);
  await expect(textSizeStepper(page).value).toHaveText("22 px");
});

/**
 * The first line of text on the Screen: the start of the leftmost, topmost
 * line of the Book's text inside the reader area; "" while none shows.
 */
async function firstLineOnScreen(page: Page): Promise<string> {
  const frame = page.frames().findLast((candidate) => candidate.url().startsWith("blob:"));
  if (!frame) return "";
  return frame
    .evaluate(() => {
      const host = window.frameElement;
      const main = window.parent.document.querySelector("main");
      if (!host || !main) return "";
      const frameBox = host.getBoundingClientRect();
      const area = main.getBoundingClientRect();
      const onScreen = (x: number) =>
        frameBox.left + x >= area.left && frameBox.left + x < area.right;
      let first: { left: number; middle: number } | null = null;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!(node.textContent ?? "").trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (rect.width < 2 || !onScreen(rect.left + 1)) continue;
          const sameColumn = first && Math.abs(rect.left - first.left) <= 5;
          if (
            !first ||
            rect.left < first.left - 5 ||
            (sameColumn && rect.top + rect.height / 2 < first.middle)
          ) {
            first = { left: rect.left, middle: rect.top + rect.height / 2 };
          }
        }
      }
      if (!first) return "";
      const caret = document.caretRangeFromPoint(first.left + 1, first.middle);
      const text = caret?.startContainer.textContent ?? "";
      return text
        .slice(caret?.startOffset ?? 0)
        .replace(/\s+/g, " ")
        .slice(0, 30);
    })
    .catch(() => "");
}

// Restyling lays the text out again: no frame may show it at the old place
// before the reader goes back to the Screen holding the Reading position.
test("switching typeface goes straight to the new layout, never through another Screen", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await importBook(page, TIME_MACHINE);
  await openBook(page, "The Time Machine");
  // Past the front matter, into running text.
  while (Number((await footer(page).textContent())?.match(/Page (\d+)/)?.[1] ?? 0) < 5) {
    await page.keyboard.press("ArrowRight");
  }
  // Turns still under way would show other Screens: wait for the Screen to settle.
  await expect
    .poll(async () => {
      const before = await firstLineOnScreen(page);
      await page.waitForTimeout(400);
      return before !== "" && before === (await firstLineOnScreen(page));
    })
    .toBe(true);
  await openSheet(page);

  for (const option of ["Source Serif", "Atkinson Hyperlegible", "Literata", "Source Serif"]) {
    const shown: string[] = [];
    const watching = (async () => {
      const end = Date.now() + 2_000;
      while (Date.now() < end) {
        const line = await firstLineOnScreen(page);
        if (line && shown.at(-1) !== line) shown.push(line);
      }
    })();
    await choose(page, { setting: "Typeface", option });
    await watching;
    expect(
      shown.length,
      `Screens shown switching to ${option}: ${shown.join(" → ")}`,
    ).toBeLessThanOrEqual(2);
  }
});

// Many EPUBs (Calibre's among them) set a font on their own paragraphs, which
// beats a font inherited from the page: the chosen typeface must still win.
test("the chosen typeface wins over a Book's own fonts, and code stays monospace", async ({
  page,
}) => {
  await importBook(page, STYLED);
  await openBook(page, "Styled Text");
  await openSheet(page);
  const fontOf = async (id: string) => {
    try {
      const frame = await bookFrame(page);
      return await frame.evaluate((id) => {
        const element = document.getElementById(id);
        return element ? getComputedStyle(element).fontFamily : null;
      }, id);
    } catch {
      return null;
    }
  };

  for (const [option, face] of [
    ["Atkinson Hyperlegible", "Atkinson Hyperlegible"],
    ["Source Serif", "Source Serif 4"],
    ["Literata", "Literata"],
  ] as const) {
    await choose(page, { setting: "Typeface", option });
    await expect.poll(() => fontOf("styled")).toMatch(new RegExp(`^"?${face}`));
    await expect.poll(() => fontOf("span")).toMatch(new RegExp(`^"?${face}`));
  }
  expect(await fontOf("code")).toMatch(/monospace/);
});

test("/settings edits the same Reading settings as the sheet, with a live sample", async ({
  page,
}) => {
  await importBook(page, NUMBERED);
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL("/settings");
  const sample = samplePage(page);
  const sampleText = sample.locator("p").first();
  await expect(sampleText).toHaveCSS("font-size", "18px");

  await choose(page, { setting: "Text size", option: "20 px" });
  await choose(page, { setting: "Typeface", option: "Atkinson Hyperlegible" });
  await choose(page, { setting: "Theme", option: "Day" });
  await expect(sampleText).toHaveCSS("font-size", "20px");
  await expect(sampleText).toHaveCSS("font-family", /^"?Atkinson Hyperlegible/);
  await expect(sample).toHaveCSS("background-color", THEMES.Day.background);

  await page.getByRole("link", { name: "Library" }).click();
  await openBook(page, "Numbered Lines");
  await expect.poll(async () => (await textStyle(page))?.fontSize).toBe("20px");
  await openSheet(page);
  await expect(
    group(page, "Typeface").getByRole("radio", { name: "Atkinson Hyperlegible" }),
  ).toBeChecked();
  await choose(page, { setting: "Text size", option: "16 px" });

  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(textSizeStepper(page).value).toHaveText("16 px");
  await expect(sampleText).toHaveCSS("font-size", "16px");
});

/**
 * Count animations of the Book's pages from now on, by watching every frame;
 * returns a function reading the count.
 */
async function countPageAnimations(page: Page) {
  await page.evaluate(() => {
    const root = document.documentElement;
    const seen = new WeakSet<Animation>();
    root.dataset.pageAnimations = "0";
    const watch = () => {
      for (const animation of document.getAnimations()) {
        const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
        if (target?.localName !== "foliate-paginator" || seen.has(animation)) continue;
        seen.add(animation);
        root.dataset.pageAnimations = String(Number(root.dataset.pageAnimations) + 1);
      }
      requestAnimationFrame(watch);
    };
    watch();
  });
  return () => page.evaluate(() => Number(document.documentElement.dataset.pageAnimations));
}

test("a Fade Page turn fades, and None turns with no animation", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const animations = await countPageAnimations(page);

  await turnForward(page);
  expect(await animations()).toBeGreaterThan(0);

  await openSheet(page);
  await choose(page, { setting: "Page turn", option: "None" });
  await page.keyboard.press("Escape");
  const before = await animations();
  await turnForward(page);
  await turnForward(page);
  expect(await animations()).toBe(before);
});

test("under reduced motion the Page turn is None and nothing animates", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  const animations = await countPageAnimations(page);

  await turnForward(page);
  await turnForward(page);
  expect(await animations()).toBe(0);

  await openSheet(page);
  const pageTurn = group(page, "Page turn");
  await expect(pageTurn.getByRole("radio", { name: "None" })).toBeChecked();
  await expect(pageTurn.getByRole("radio", { name: "Fade" })).toBeDisabled();
  await expect(pageTurn).toContainText("reduced motion");
  await expect(sheet(page)).toHaveCSS("animation-name", "none");
});

for (const theme of ["Day", "Paper", "Night"] as const) {
  test(`the ${theme} theme's text meets 4.5:1 contrast`, async ({ page }) => {
    await importBook(page, TIME_MACHINE);
    await openBook(page, "The Time Machine");
    await openSheet(page);
    await choose(page, { setting: "Theme", option: theme });
    await expect.poll(() => readerBackground(page)).toBe(THEMES[theme].background);

    const background = await readerBackground(page);
    // The Book's frame must not paint a canvas of its own over the theme: a
    // frame does when its colour scheme differs from the page around it.
    const frameElement = await (await bookFrame(page)).frameElement();
    const schemes = await frameElement.evaluate((frame) =>
      frame instanceof HTMLIFrameElement && frame.contentDocument
        ? [
            getComputedStyle(frame).colorScheme,
            getComputedStyle(frame.contentDocument.documentElement).colorScheme,
          ]
        : [],
    );
    expect(schemes).toHaveLength(2);
    expect(schemes[0]).toBe(schemes[1]);
    await expect.poll(async () => (await textStyle(page))?.color).toBe(THEMES[theme].text);
    expect(contrast(THEMES[theme].text, background)).toBeGreaterThanOrEqual(4.5);
    const footerColours = await footer(page).evaluate((el) => [
      getComputedStyle(el).color,
      getComputedStyle(el).backgroundColor,
    ]);
    expect(contrast(footerColours[0] ?? "", footerColours[1] ?? "")).toBeGreaterThanOrEqual(4.5);

    // Checked once the sheet has finished rising in, not halfway faded.
    await settled(sheet(page));
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(
      serious.map(
        (v) => `${v.id}: ${v.help} ${v.nodes.map((n) => n.html + n.failureSummary).join(" | ")}`,
      ),
    ).toEqual([]);
  });
}

test("the text-size Stepper steps through every size, live, and stops at each end", async ({
  page,
}) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  await openSheet(page);
  const { value, smaller, larger } = textSizeStepper(page);
  await expect(value).toHaveText("18 px");
  // Opening the sheet focuses its first control.
  await expect(smaller).toBeFocused();
  // Each button is announced with the size it would change.
  await expect(larger).toHaveAccessibleDescription("18 px");
  await expect(smaller).toHaveAccessibleDescription("18 px");

  for (const size of [...TEXT_SIZES].filter((s) => s < 18).reverse()) {
    await smaller.click();
    await expect(value).toHaveText(`${size} px`);
    await expect.poll(async () => (await textStyle(page))?.fontSize).toBe(`${size}px`);
  }
  await expect(smaller).toBeDisabled();
  await expect(larger).toBeEnabled();

  // By keyboard: Enter steps up; at the largest size the button stays focused but does nothing.
  await larger.focus();
  for (const size of TEXT_SIZES.slice(1)) {
    await page.keyboard.press("Enter");
    await expect(value).toHaveText(`${size} px`);
    await expect.poll(async () => (await textStyle(page))?.fontSize).toBe(`${size}px`);
  }
  await expect(larger).toBeDisabled();
  await expect(larger).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(value).toHaveText("24 px");
  await expect(larger).toHaveAccessibleDescription("24 px");

  await page.keyboard.press("Shift+Tab");
  await expect(smaller).toBeFocused();
  await page.keyboard.press("Space");
  await expect(value).toHaveText("22 px");
  await expect(larger).toBeEnabled();
});

test("each Reading settings control is named, shows its chosen value and works by keyboard", async ({
  page,
}) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  await openSheet(page);

  for (const [setting, chosen] of [
    ["Typeface", "Literata"],
    ["Theme", "Paper"],
    ["Line spacing", "Normal"],
    ["Margins", "Normal"],
    ["Page turn", "Fade"],
  ] as const) {
    const radios = group(page, setting).getByRole("radio");
    await expect(radios.first()).toBeVisible();
    await expect(group(page, setting).getByRole("radio", { checked: true })).toHaveAccessibleName(
      chosen,
    );
    await expect(group(page, setting).getByRole("radio", { checked: true })).toHaveCount(1);
  }

  // Arrow keys move the choice within a group, and it applies at once.
  await group(page, "Line spacing").getByRole("radio", { checked: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(group(page, "Line spacing").getByRole("radio", { name: "Airy" })).toBeChecked();
  await expect.poll(async () => (await textStyle(page))?.lineHeight).toBe(1.85);

  await group(page, "Typeface").getByRole("radio", { checked: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(group(page, "Typeface").getByRole("radio", { name: "Source Serif" })).toBeChecked();
  await expect.poll(async () => (await textStyle(page))?.fontFamily).toMatch(/^"?Source Serif 4/);

  await group(page, "Theme").getByRole("radio", { checked: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(group(page, "Theme").getByRole("radio", { name: "Night" })).toBeChecked();
  await expect.poll(() => readerBackground(page)).toBe(THEMES.Night.background);
});

test("segments are equal, with the chosen one raised", async ({ page }) => {
  await importBook(page, NUMBERED);
  await openBook(page, "Numbered Lines");
  await openSheet(page);
  await settled(sheet(page));

  for (const setting of ["Line spacing", "Margins", "Page turn"]) {
    const segments = group(page, setting).locator("label");
    const widths = await segments.evaluateAll((labels) =>
      labels.map((label) => label.getBoundingClientRect().width),
    );
    expect(widths.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
    await expect(segments.filter({ has: page.locator("input:checked") })).not.toHaveCSS(
      "box-shadow",
      "none",
    );
    await expect(segments.filter({ has: page.locator("input:not(:checked)") }).first()).toHaveCSS(
      "box-shadow",
      "none",
    );
  }
});

test("typefaces are set in their own face, and theme tiles draw Aa in their theme", async ({
  page,
}) => {
  await importBook(page, NUMBERED);
  for (const where of ["sheet", "settings"] as const) {
    if (where === "sheet") {
      await openBook(page, "Numbered Lines");
      await openSheet(page);
    } else {
      await page.goto("/settings");
    }
    for (const [option, face] of [
      ["Literata", "Literata"],
      ["Source Serif", "Source Serif 4"],
      ["Atkinson Hyperlegible", "Atkinson Hyperlegible"],
    ] as const) {
      await expect(group(page, "Typeface").locator("label").filter({ hasText: option })).toHaveCSS(
        "font-family",
        new RegExp(`^"?${face}`),
      );
    }
    for (const theme of ["Day", "Paper", "Night"] as const) {
      const tile = group(page, "Theme")
        .locator("label")
        .filter({ has: page.getByRole("radio", { name: theme, exact: true }) })
        .locator("[data-reader-theme]");
      await expect(tile).toContainText("Aa");
      await expect(tile).toContainText(theme);
      await expect(tile).toHaveCSS("background-color", THEMES[theme].background);
      await expect(tile).toHaveCSS("color", THEMES[theme].text);
    }
  }
});

test("Settings uses the same controls, with 0 serious axe issues in every theme", async ({
  page,
}) => {
  await importBook(page, NUMBERED);
  await page.goto("/settings");
  const { value, larger } = textSizeStepper(page);
  await expect(value).toHaveText("18 px");
  await larger.click();
  await expect(value).toHaveText("20 px");
  await expect(samplePage(page).locator("p").first()).toHaveCSS("font-size", "20px");

  for (const theme of ["Day", "Paper", "Night"] as const) {
    await choose(page, { setting: "Theme", option: theme });
    await expectNoSeriousAxeIssues(page);
  }
});

test("Settings sets Reading defaults beside a sample page, stacked on a narrow window", async ({
  page,
}) => {
  await importBook(page, NUMBERED);
  await page.goto("/settings");
  const title = page.getByRole("heading", { level: 1, name: "Settings" });
  const defaults = page.getByRole("heading", { level: 2, name: "Reading defaults" });
  await expect(defaults).toHaveCSS("font-size", "30px");
  if (sideBySide(page)) await expect(title).toHaveCSS("font-size", "60px");

  // The sample page: a chapter heading and two justified paragraphs.
  const sample = samplePage(page);
  await expect(sample).toContainText("Chapter 1");
  const paragraphs = sample.locator("p");
  await expect(paragraphs).toHaveCount(2);
  await expect(paragraphs.first()).toContainText("It is a truth universally acknowledged");
  for (const paragraph of await paragraphs.all()) {
    await expect(paragraph).toHaveCSS("text-align", "justify");
  }

  // The controls sit in one column under the heading; the sample beside them, or below.
  const box = async (locator: Locator) => {
    const rect = await locator.boundingBox();
    if (!rect) throw new Error("Not laid out");
    return rect;
  };
  const [titleBox, headingBox, themeBox, typefaceBox, sizeBox, sampleBox] = await Promise.all([
    box(title),
    box(defaults),
    box(group(page, "Theme")),
    box(group(page, "Typeface")),
    box(group(page, "Text size")),
    box(sample),
  ]);
  expect(headingBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
  expect(themeBox.y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height);
  for (const control of [typefaceBox, sizeBox]) {
    expect(Math.abs(control.x - themeBox.x)).toBeLessThanOrEqual(1);
  }
  const controlsBottom = Math.max(themeBox.y + themeBox.height, sizeBox.y + sizeBox.height);
  if (sideBySide(page)) {
    expect(sampleBox.x).toBeGreaterThanOrEqual(themeBox.x + themeBox.width);
    expect(sampleBox.y).toBeLessThan(controlsBottom);
  } else {
    expect(sampleBox.y).toBeGreaterThanOrEqual(controlsBottom);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  // A change shows on the sample at once, in the chosen theme, face and size.
  await choose(page, { setting: "Theme", option: "Night" });
  await choose(page, { setting: "Typeface", option: "Source Serif" });
  await choose(page, { setting: "Text size", option: "22 px" });
  await expect(sample).toHaveCSS("background-color", THEMES.Night.background);
  await expect(sample).toHaveCSS("color", THEMES.Night.text);
  await expect(paragraphs.first()).toHaveCSS("font-size", "22px");
  await expect(paragraphs.first()).toHaveCSS("font-family", /^"?Source Serif 4/);
  await expectNoSeriousAxeIssues(page);
});
