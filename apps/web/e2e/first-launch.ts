import { expect, type Page } from "@playwright/test";
import { isDesktop } from "./app-layout";

/**
 * The screen's one picture is on show and loaded, and it is decorative: an
 * empty alt, so assistive tech passes over it.
 */
export async function expectDecorativeArtwork(page: Page) {
  const artwork = page.locator("img");
  await expect(artwork).toHaveCount(1);
  await expect(artwork).toHaveAttribute("alt", "");
  await expect(artwork).toBeVisible();
  await expect
    .poll(() => artwork.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  await expect(page.getByRole("img")).toHaveCount(0);
}

/** The animation the screen's picture runs ("none" when it runs none), and how many times. */
export function artworkAnimation(page: Page) {
  return page.locator("img").evaluate((img) => {
    const style = getComputedStyle(img);
    return { name: style.animationName, iterations: style.animationIterationCount };
  });
}

/** Hold the library's file storage open, so the splash stays on screen. */
export async function holdSplash(page: Page) {
  await page.addInitScript(() => {
    navigator.storage.getDirectory = () => new Promise(() => {});
  });
}

/**
 * Below 768 px a first launch opens on the intro; skip it to the welcome. From
 * 768 px there is no intro, so this does nothing.
 */
export async function skipIntro(page: Page) {
  if (isDesktop(page)) return;
  await expect(page).toHaveURL("/intro");
  await page.getByRole("link", { name: "Skip" }).click();
}
