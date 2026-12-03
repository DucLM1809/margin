import type { Locator, Page } from "@playwright/test";

/**
 * Window width from which the reader takes its wide layout: round turn buttons,
 * Contents as a side panel, Text & theme as a popover. Mirrors WIDE_MIN_WIDTH
 * in @margin/epub, which can't be imported here (it loads foliate-js, a
 * browser-only module).
 */
export const WIDE_MIN_WIDTH = 900;

/**
 * Reader area width from which Notes sit in margin columns beside a Spread,
 * rather than as markers in the text. Mirrors MARGIN_NOTES_MIN_WIDTH in @margin/epub.
 */
export const MARGIN_NOTES_MIN_WIDTH = 1528;

/** Whether the page's window takes the reader's wide layout. */
export function isWide(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) >= WIDE_MIN_WIDTH;
}

/** Wait until a sheet has finished rising or dropping in, so it is measured where it rests. */
export async function settled(sheet: Locator) {
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
}
