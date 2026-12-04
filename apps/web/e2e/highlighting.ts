import { expect, type Frame, type Page } from "@playwright/test";
import path from "node:path";
import type { ViewportBox } from "./pixels";
import { readFromDetail } from "./book-detail-page";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
/** A Book of numbered lines, "Line n. The quick brown fox jumps over the lazy dog.", each `p#line-n`. */
export const NUMBERED = path.join(FIXTURES, "synthetic/numbered-lines.epub");

/** Import the numbered-lines Book and open it in the reader. */
export async function importAndOpen(page: Page) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();
  await (await chooser).setFiles(NUMBERED);
  await page.getByRole("link", { name: "Go to library" }).click();
  const books = page.getByRole("list", { name: "Books" }).getByRole("listitem");
  await expect(books).toHaveCount(1);
  await books.getByRole("link").click();
  await readFromDetail(page);
  await expect(page).toHaveURL(/\/read\/[\w-]+$/);
  await expect(page.getByRole("contentinfo")).toContainText("Page ");
}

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

/** Drag the mouse over some words of a numbered line, from their first letter to their last. */
export async function dragOver(page: Page, target: { line: number; words: string }) {
  const box = await wordsBox(page, target);
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 1, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, y, { steps: 4 });
  await page.mouse.move(box.x + box.width - 1, y, { steps: 4 });
  await page.mouse.up();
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
