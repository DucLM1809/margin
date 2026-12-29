import { expect, type Page } from "@playwright/test";

/** The reader's footer, which names the Page the Screen starts on. */
export const footer = (page: Page) => page.getByRole("contentinfo");

/** The Page number the reader's footer shows. */
export async function footerPage(page: Page): Promise<number> {
  return Number(/Page (\d+) of/.exec((await footer(page).textContent()) ?? "")?.[1]);
}

/** A Page of a PDF on the Screen, by number. */
export const pageSheet = (page: Page, number: number) =>
  page.getByTestId("page-frame").locator(`[data-page="${number}"]`);

/** Turn one Page forward in the reader, waiting for the next Screen. */
export async function turnPage(page: Page) {
  const before = (await footer(page).textContent()) ?? "";
  // A key pressed before the Book is shown turns nothing: press again.
  await expect(async () => {
    await page.keyboard.press("ArrowRight");
    await expect(footer(page)).not.toHaveText(before, { timeout: 1_000 });
  }).toPass();
}
