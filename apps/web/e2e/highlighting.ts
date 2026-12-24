import { expect, type Frame, type Page } from "@playwright/test";
import { distance, dominant, fromHex, pixelsIn, type ViewportBox } from "./pixels";

/** The field to write a Note on a passage in. */
export const noteField = (page: Page, passage: string) =>
  page.getByRole("textbox", { name: `Note on “${passage}”` });
/** The marker in the text that opens a passage's Note, below the margin columns' width. */
export const noteMarker = (page: Page, passage: string) =>
  page.getByRole("button", { name: `Note on “${passage}”` });
/** The sheet a Note is written and shown in, below the margin columns' width */
export const noteSheet = (page: Page) =>
  page.getByRole("dialog", { name: /^Note( in the margin)?$/ });

export const selectionBar = (page: Page) => page.getByRole("toolbar", { name: "Selected text" });
export const highlightBar = (page: Page) => page.getByRole("toolbar", { name: "Highlight" });
export const swatch = (bar: ReturnType<typeof selectionBar>, colour: string) =>
  bar.getByRole("button", { name: `${colour} highlight` });

/** The iframe holding the Book's current section. */
export async function bookFrame(page: Page): Promise<Frame> {
  const found: { frame: Frame | undefined } = { frame: undefined };
  await expect.poll(async () => (found.frame = await shownFrame(page)) !== undefined).toBe(true);
  if (!found.frame) throw new Error("No book frame");
  return found.frame;
}

/** The newest Book frame, past the hidden copies the Curl page-turn style keeps (packages/epub/src/curl.ts). */
async function shownFrame(page: Page): Promise<Frame | undefined> {
  for (const frame of page.frames().toReversed()) {
    if (!frame.url().startsWith("blob:")) continue;
    try {
      const copy = await (
        await frame.frameElement()
      ).evaluate((element) => {
        const root = element.getRootNode();
        return root instanceof ShadowRoot && root.host.hasAttribute("data-curl-twin");
      });
      if (!copy) return frame;
    } catch {
      // Detached by a section change.
    }
  }
  return undefined;
}

/** Where some words of a numbered line are on screen, in the page's viewport. */
export async function wordsBox(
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

/**
 * Where a passage of any Book is on the Screen showing, in the page's viewport;
 * null while it isn't on it. The passage must lie in one text node and one line.
 */
export async function passageBox(page: Page, passage: string): Promise<ViewportBox | null> {
  try {
    const area = await page.getByRole("main").boundingBox();
    const frame = await bookFrame(page);
    const frameBox = await (await frame.frameElement()).boundingBox();
    if (!area || !frameBox) return null;
    const boxes = await frame.evaluate((passage) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const found: ViewportBox[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent?.indexOf(passage) ?? -1;
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + passage.length);
        const rect = range.getBoundingClientRect();
        found.push({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
      }
      return found;
    }, passage);
    const onScreen = boxes
      .map((box) => ({ ...box, x: box.x + frameBox.x, y: box.y + frameBox.y }))
      .find((box) => box.x >= area.x && box.x + box.width <= area.x + area.width);
    return onScreen ?? null;
  } catch {
    // The section is being swapped in.
    return null;
  }
}

/** Drag the mouse across a box of text, from its first letter to its last. */
export async function dragAcross(page: Page, box: ViewportBox) {
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 1, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, y, { steps: 4 });
  await page.mouse.move(box.x + box.width - 1, y, { steps: 4 });
  await page.mouse.up();
}

/** Drag the mouse over some words of a numbered line, from their first letter to their last. */
export async function dragOver(page: Page, target: { line: number; words: string }) {
  await dragAcross(page, await wordsBox(page, target));
}

/** Highlight some words of a numbered line in a colour, and wait until it is saved. */
export async function highlight(
  page: Page,
  target: { line: number; words: string; colour: string },
) {
  await dragOver(page, target);
  await swatch(selectionBar(page), target.colour).click();
  await expect(swatch(highlightBar(page), target.colour)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(highlightBar(page)).toBeHidden();
}

/** Click the middle of some words of a numbered line. */
export async function tap(page: Page, target: { line: number; words: string }) {
  const box = await wordsBox(page, target);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

/** A reader theme token's value, as the reader resolves it. */
export function token(page: Page, name: string): Promise<string> {
  return page
    .locator("[data-reader-theme]")
    .first()
    .evaluate((el, name) => getComputedStyle(el).getPropertyValue(name).trim(), name);
}

/**
 * The colour mostly drawn behind some words, their letters left out: the
 * Highlight's fill, if one is drawn there, else the page.
 */
export async function fillOver(page: Page, target: { line: number; words: string }) {
  const ink = fromHex(await token(page, "--reader-ink"));
  const pixels = await pixelsIn(page, await wordsBox(page, target));
  return dominant(pixels.filter((pixel) => distance(pixel, ink) > 60));
}

/**
 * Playwright's touchscreen only taps, so the pointer events are sent to the
 * overlay over the Book, where the reader takes its input (ADR-0003).
 */
export async function longPress(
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
