import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeIssues } from "./axe";
import { newDevice, signIn } from "./devices";
import { importAndOpen } from "./library";
import { newAddress } from "./mail-sink";
import { choose } from "./reading-controls";
import { footer } from "./reader-page";
import { firstVisibleLine, lineAfterTurn, visibleLines } from "./visible-lines";

// On the numbered-lines Book: the line a Screen starts with says exactly where a turn landed.

const pageTurn = (page: Page) => page.getByRole("group", { name: "Page turn" });
const curlLayer = (page: Page) => page.locator("canvas[data-page-curl]");

const openSettings = (page: Page) =>
  page.getByRole("button", { name: "Text and theme", exact: true }).click();

async function chooseInReader(page: Page, option: "Curl" | "Fade" | "None") {
  await openSettings(page);
  await choose(page, { setting: "Page turn", option });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Text and theme" })).toBeHidden();
}

async function countCurls(page: Page) {
  await page.evaluate(() => {
    const root = document.documentElement;
    root.dataset["curls"] = "0";
    new MutationObserver((changes) => {
      const added = changes
        .flatMap((change) => [...change.addedNodes])
        .filter((node) => node instanceof HTMLCanvasElement && node.matches("[data-page-curl]"));
      root.dataset["curls"] = String(Number(root.dataset["curls"]) + added.length);
    }).observe(document.body, { childList: true, subtree: true });
  });
  return () => page.evaluate(() => Number(document.documentElement.dataset["curls"]));
}

/** Rest on the Screen, as a reader does: the curl gets the next Screen ready meanwhile. */
async function rest(page: Page) {
  await expect(curlLayer(page)).toHaveCount(0);
  await page.waitForTimeout(1000);
}

async function turn(page: Page, how: "ArrowRight" | "ArrowLeft" | "tap") {
  const before = await firstVisibleLine(page);
  if (how === "tap") await page.getByRole("button", { name: "Next screen" }).first().click();
  else await page.keyboard.press(how);
  const line = await lineAfterTurn(page, before);
  await rest(page);
  return line;
}

async function jumpToChapter2(page: Page) {
  const before = await firstVisibleLine(page);
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await page.getByRole("button", { name: /Chapter 2/ }).click();
  await lineAfterTurn(page, before);
}

test("Curl is kept, and its key and tap turns land on the same Screens as Fade's", async ({
  page,
}) => {
  // A rest after each of its 12 turns.
  test.slow();
  await importAndOpen(page);
  await jumpToChapter2(page);
  // Back over the start of a chapter, forward over it again, and back to where they began.
  const turns = ["ArrowLeft", "ArrowLeft", "ArrowRight", "tap", "ArrowRight", "ArrowLeft"] as const;
  const start = await firstVisibleLine(page);
  const withFade: number[] = [];
  for (const how of turns) withFade.push(await turn(page, how));
  expect(withFade.at(-1)).toBe(start);

  await chooseInReader(page, "Curl");
  // The choice is saved in the background.
  await rest(page);
  await page.reload();
  await expect(footer(page)).toContainText("Page ");
  const curls = await countCurls(page);
  await rest(page);
  const withCurl: number[] = [];
  for (const how of turns) withCurl.push(await turn(page, how));

  expect(withCurl).toEqual(withFade);
  // The first fades: a Book just opened gets the Screen after ready, not the chapter before.
  expect(await curls()).toBe(turns.length - 1);
  await openSettings(page);
  await expect(pageTurn(page).getByRole("radio", { name: "Curl" })).toBeChecked();
});

test("quick turns with Curl each count, without waiting for the page to land", async ({ page }) => {
  await importAndOpen(page);
  const first = await firstVisibleLine(page);
  const second = await turn(page, "ArrowRight");
  const third = await turn(page, "ArrowRight");
  await turn(page, "ArrowLeft");
  expect(await turn(page, "ArrowLeft")).toBe(first);
  await chooseInReader(page, "Curl");
  await rest(page);
  const curls = await countCurls(page);

  await page.keyboard.press("ArrowRight");
  await expect(curlLayer(page)).toBeVisible();
  await page.keyboard.press("ArrowRight");

  await expect.poll(() => firstVisibleLine(page)).toBe(third);
  expect(third).toBeGreaterThan(second);
  await expect(curlLayer(page)).toHaveCount(0);
  expect(await curls()).toBeGreaterThan(0);
});

test("a restyle while the page curls over keeps the place turned to", async ({ page }) => {
  await importAndOpen(page);
  await openSettings(page);
  await choose(page, { setting: "Line spacing", option: "Compact" });
  await choose(page, { setting: "Page turn", option: "None" });
  await page.keyboard.press("Escape");
  await jumpToChapter2(page);
  // Far enough in for the Screens before to take more than one Screen more in airy lines.
  let line = await firstVisibleLine(page);
  for (let count = 0; count < 6; count++) {
    await page.keyboard.press("ArrowRight");
    line = await lineAfterTurn(page, line);
  }
  await turn(page, "ArrowLeft");
  await chooseInReader(page, "Curl");
  await openSettings(page);
  await rest(page);

  // Airy lines put the Book on a later Screen of its section, so a turn counted there would go astray.
  await page.evaluate(() => {
    const airy = [...document.querySelectorAll("label")].find(
      ({ textContent }) => textContent === "Airy",
    );
    if (!airy) throw new Error("No Airy line spacing");
    new MutationObserver((_, observer) => {
      if (!document.querySelector("canvas[data-page-curl]")) return;
      observer.disconnect();
      airy.click();
    }).observe(document.body, { childList: true, subtree: true });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  });

  await expect(page.getByRole("radio", { name: "Airy" })).toBeChecked();
  await expect(curlLayer(page)).toHaveCount(0);
  await rest(page);
  // Its Screen holds the line the turn led to, wherever the airy lines put it.
  const lines = (await visibleLines(page)).map(({ n }) => n);
  expect(lines).toContain(line);
});

test("a jump never curls", async ({ page }) => {
  await importAndOpen(page);
  await chooseInReader(page, "Curl");
  await rest(page);
  const curls = await countCurls(page);

  await jumpToChapter2(page);

  expect(await curls()).toBe(0);
});

test("Page turns are announced with Curl on, and the copies behind it stay out of the way", async ({
  page,
}) => {
  await importAndOpen(page);
  await chooseInReader(page, "Curl");
  await rest(page);
  const curls = await countCurls(page);
  const announcer = page.getByRole("status").filter({ hasText: /Page \d+ of 24/ });
  await expect(announcer).toHaveText(/Page 1 of 24/);

  for (let count = 0; count < 4; count++) await turn(page, "ArrowRight");

  await expect(announcer).toHaveText(/Page [2-9] of 24/);
  expect(await curls()).toBeGreaterThan(0);
  await expectNoSeriousAxeIssues(page);
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("Curl shows as Fade, and the setting still says Curl and why", async ({ page }) => {
    await importAndOpen(page);
    await chooseInReader(page, "Curl");
    await rest(page);
    const curls = await countCurls(page);

    await turn(page, "ArrowRight");
    await turn(page, "tap");

    expect(await curls()).toBe(0);
    await openSettings(page);
    await expect(pageTurn(page).getByRole("radio", { name: "Curl" })).toBeChecked();
    await expect(pageTurn(page)).toContainText("reduced motion, so Curl shows as Fade");
    await choose(page, { setting: "Page turn", option: "None" });
    await expect(pageTurn(page)).not.toContainText("reduced motion");
  });
});

test(
  "Curl chosen on one Device is chosen on the other",
  { tag: "@desktop" },
  async ({ browser, baseURL }) => {
    if (!baseURL) throw new Error("No baseURL");
    const email = newAddress();
    const [laptop, desktop] = [
      await newDevice({ browser, baseURL }),
      await newDevice({ browser, baseURL }),
    ];
    await signIn(laptop, email);
    await signIn(desktop, email);
    await importAndOpen(laptop);
    await importAndOpen(desktop);
    await openSettings(desktop);

    await chooseInReader(laptop, "Curl");

    await expect(pageTurn(desktop).getByRole("radio", { name: "Curl" })).toBeChecked({
      timeout: 15_000,
    });
  },
);
