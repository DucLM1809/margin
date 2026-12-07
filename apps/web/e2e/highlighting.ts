import { expect, type Frame, type Page } from "@playwright/test";
import path from "node:path";
import { distance, dominant, fromHex, pixelsIn, type ViewportBox } from "./pixels";
import { readFromDetail } from "./book-detail-page";
import { chooseFilesButton } from "./app-layout";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
/** A Book of numbered lines, "Line n. The quick brown fox jumps over the lazy dog.", each `p#line-n`. */
export const NUMBERED = path.join(FIXTURES, "synthetic/numbered-lines.epub");

/** Import the numbered-lines Book into an empty library and open its detail page. */
export async function importAndOpenDetail(page: Page) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();
  await (await chooser).setFiles(NUMBERED);
  await page.getByRole("link", { name: "Go to library" }).click();
  const books = page.getByRole("list", { name: "Books" }).getByRole("listitem");
  await expect(books).toHaveCount(1);
  await books.getByRole("link").click();
  await expect(page).toHaveURL(/\/book\/[\w-]+$/);
}

/** Import the numbered-lines Book and open it in the reader. */
export async function importAndOpen(page: Page) {
  await importAndOpenDetail(page);
  await readFromDetail(page);
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(page.getByRole("contentinfo")).toContainText("Page ");
}

/** The field to write a Note on a passage in. */
export const noteField = (page: Page, passage: string) =>
  page.getByRole("textbox", { name: `Note on “${passage}”` });
/** The marker in the text that opens a passage's Note, below the margin columns' width. */
export const noteMarker = (page: Page, passage: string) =>
  page.getByRole("button", { name: `Note on “${passage}”` });
/** The sheet a Note is written and shown in, below the margin columns' width. */
export const noteSheet = (page: Page) => page.getByRole("dialog", { name: "Note" });

export const selectionBar = (page: Page) => page.getByRole("toolbar", { name: "Selected text" });
export const highlightBar = (page: Page) => page.getByRole("toolbar", { name: "Highlight" });
export const swatch = (bar: ReturnType<typeof selectionBar>, colour: string) =>
  bar.getByRole("button", { name: `${colour} highlight` });

/** The iframe holding the Book's current section. */
export async function bookFrame(page: Page): Promise<Frame> {
  const current = () => page.frames().findLast((frame) => frame.url().startsWith("blob:"));
  await expect.poll(() => current() !== undefined).toBe(true);
  const frame = current();
  if (!frame) throw new Error("No book frame");
  return frame;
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
