import { expect, type Page } from "@playwright/test";
import { bookFrame } from "./highlighting";

// Which lines of the numbered-lines fixture the reader shows, to follow the
// Reading position across Page turns and window sizes.

/**
 * Numbers of the numbered-lines fixture's lines that are on screen, with the
 * page x of each, in reading order. Empty while a section is being swapped in.
 */
export async function visibleLines(page: Page): Promise<{ n: number; x: number }[]> {
  try {
    const area = await page.getByRole("main").boundingBox();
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

export async function firstVisibleLine(page: Page): Promise<number> {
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
export async function lineAfterTurn(page: Page, before: number): Promise<number> {
  const seen = { line: 0 };
  await expect
    .poll(async () => {
      seen.line = (await visibleLines(page))[0]?.n ?? 0;
      return seen.line > 0 && seen.line !== before;
    })
    .toBe(true);
  return seen.line;
}
