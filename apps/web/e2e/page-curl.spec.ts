import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeIssues } from "./axe";
import { newDevice, signIn } from "./devices";
import { highlightBar, selectionBar, swatch, wordsBox } from "./highlighting";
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

/** Where a touch is: shares of the page frame's width and height. */
interface Spot {
  x: number;
  y: number;
}

/** A real touch, through Chromium's input: Playwright's own touchscreen only taps. */
async function touch(page: Page) {
  const frame = await page.getByTestId("page-frame").boundingBox();
  if (!frame) throw new Error("No page frame");
  const client = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", spots: Spot[]) =>
    client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: spots.map(({ x, y }, id) => ({
        x: frame.x + frame.width * x,
        y: frame.y + frame.height * y,
        id,
      })),
    });
  return {
    down: (...spots: Spot[]) => send("touchStart", spots),
    /** Drag one finger there in small steps. */
    async drag({ from, to }: { from: Spot; to: Spot }) {
      const steps = 8;
      for (let step = 1; step <= steps; step++) {
        const at = (start: number, end: number) => start + ((end - start) * step) / steps;
        await send("touchMove", [{ x: at(from.x, to.x), y: at(from.y, to.y) }]);
      }
    },
    /** Lift the finger after holding it still, so it is no flick. */
    async letGo() {
      await page.waitForTimeout(200);
      await send("touchEnd", []);
    },
    lift: () => send("touchEnd", []),
    cancel: () => send("touchCancel", []),
  };
}

/** Press at one spot, drag to another and let go there without a flick. */
async function dragPage(page: Page, { from, to }: { from: Spot; to: Spot }) {
  const finger = await touch(page);
  await finger.down(from);
  await finger.drag({ from, to });
  await finger.letGo();
}

/** The Reading position saved for the only Book on this Device, with when it was saved. */
const savedPosition = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const opening = indexedDB.open("margin");
        opening.onerror = () => reject(new Error("No library"));
        opening.onsuccess = () => {
          const reading = opening.result
            .transaction("readingPositions")
            .objectStore("readingPositions")
            .getAll();
          reading.onerror = () => reject(new Error("No Reading positions"));
          reading.onsuccess = () => {
            opening.result.close();
            resolve(JSON.stringify(reading.result));
          };
        };
      }),
  );

/** The shape the page before the fold is cut to, as its corners in px. */
const cutTo = (page: Page) =>
  page.evaluate(() => {
    const [cut] = [...document.querySelectorAll("foliate-paginator")]
      .filter((each) => each instanceof HTMLElement)
      .flatMap(({ style }) => (style.clipPath === "" ? [] : [style.clipPath]));
    return [...(cut ?? "").matchAll(/([\d.-]+)px ([\d.-]+)px/g)].map(([, x, y]) => ({
      x: Number(x),
      y: Number(y),
    }));
  });

/** Where the fold crosses the top and the bottom of the page. */
async function fold(page: Page) {
  const corners = await cutTo(page);
  const bottom = Math.max(...corners.map(({ y }) => y));
  const edgeAt = (level: number) =>
    Math.max(...corners.filter(({ y }) => y === level).map(({ x }) => x));
  return { top: edgeAt(0), bottom: edgeAt(bottom) };
}

const RIGHT_EDGE = { x: 0.95, y: 0.5 };
const LEFT_EDGE = { x: 0.05, y: 0.5 };

test.describe("a finger on the page", { tag: "@phone" }, () => {
  test.beforeEach(async ({ page }) => {
    await importAndOpen(page);
    await chooseInReader(page, "Curl");
    await rest(page);
  });

  test("a drag past the middle turns, a short one springs back, and one from the left goes back", async ({
    page,
  }) => {
    const first = await firstVisibleLine(page);
    const saved = await savedPosition(page);
    const curls = await countCurls(page);

    await dragPage(page, { from: RIGHT_EDGE, to: { x: 0.65, y: 0.5 } });
    await rest(page);
    expect(await curls()).toBe(1);
    expect(await firstVisibleLine(page)).toBe(first);
    expect(await savedPosition(page)).toBe(saved);
    await expect(footer(page)).toContainText("Page 1 of 24");

    await dragPage(page, { from: RIGHT_EDGE, to: { x: 0.4, y: 0.5 } });
    const second = await lineAfterTurn(page, first);
    await rest(page);
    const savedAtSecond = await savedPosition(page);
    expect(savedAtSecond).not.toBe(saved);

    await dragPage(page, { from: LEFT_EDGE, to: { x: 0.35, y: 0.5 } });
    await rest(page);
    expect(await firstVisibleLine(page)).toBe(second);
    expect(await savedPosition(page)).toBe(savedAtSecond);

    await dragPage(page, { from: LEFT_EDGE, to: { x: 0.6, y: 0.5 } });
    expect(await lineAfterTurn(page, second)).toBe(first);
    await rest(page);
    expect(await curls()).toBe(4);
    // The turns a finger makes are the turns the keys make.
    expect(await turn(page, "ArrowRight")).toBe(second);
  });

  test("the page follows the finger: straight from the middle of its edge, tilted from a corner", async ({
    page,
  }) => {
    const finger = await touch(page);
    await finger.down(RIGHT_EDGE);
    await finger.drag({ from: RIGHT_EDGE, to: { x: 0.8, y: 0.5 } });
    await expect(curlLayer(page)).toBeVisible();
    const early = await fold(page);
    expect(early.top).toBeCloseTo(early.bottom, 1);
    await finger.drag({ from: { x: 0.8, y: 0.5 }, to: { x: 0.6, y: 0.55 } });
    await expect.poll(async () => (await fold(page)).top).toBeLessThan(early.top - 20);
    const late = await fold(page);
    expect(late.top).toBeCloseTo(late.bottom, 1);
    await finger.drag({ from: { x: 0.6, y: 0.55 }, to: { x: 0.9, y: 0.5 } });
    await expect.poll(async () => (await fold(page)).top).toBeGreaterThan(early.top);
    await finger.letGo();
    await rest(page);

    for (const [y, peeled] of [
      [0.78, "bottom"],
      [0.12, "top"],
    ] as const) {
      const corner = { x: 0.95, y };
      await finger.down(corner);
      await finger.drag({ from: corner, to: { x: 0.6, y } });
      await expect(curlLayer(page)).toBeVisible();
      const { top, bottom } = await fold(page);
      if (peeled === "bottom") expect(bottom).toBeLessThan(top - 20);
      else expect(top).toBeLessThan(bottom - 20);
      await finger.letGo();
      await rest(page);
    }
    await expect(footer(page)).toContainText("Page 1 of 24");
  });

  test("a flick turns before the middle", async ({ page }) => {
    const before = await firstVisibleLine(page);
    const curls = await countCurls(page);
    const finger = await touch(page);

    await finger.down(RIGHT_EDGE);
    await finger.drag({ from: RIGHT_EDGE, to: { x: 0.65, y: 0.5 } });
    await finger.lift();

    await lineAfterTurn(page, before);
    await rest(page);
    expect(await curls()).toBe(1);
  });

  test("a cancelled touch, a second finger or a key lets the page spring back", async ({
    page,
  }) => {
    const before = await firstVisibleLine(page);
    const saved = await savedPosition(page);
    const finger = await touch(page);
    const pastMiddle = { x: 0.3, y: 0.5 };
    const hold = async () => {
      await finger.down(RIGHT_EDGE);
      await finger.drag({ from: RIGHT_EDGE, to: pastMiddle });
      await expect(curlLayer(page)).toBeVisible();
    };

    await hold();
    await finger.cancel();
    await rest(page);
    expect(await firstVisibleLine(page)).toBe(before);

    await hold();
    await finger.down(pastMiddle, { x: 0.6, y: 0.7 });
    await expect(curlLayer(page)).toHaveCount(0);
    await finger.lift();
    await rest(page);
    expect(await firstVisibleLine(page)).toBe(before);
    expect(await savedPosition(page)).toBe(saved);

    // The key's own turn is the only one.
    await hold();
    await page.keyboard.press("ArrowRight");
    const second = await lineAfterTurn(page, before);
    await finger.letGo();
    await rest(page);
    expect(await firstVisibleLine(page)).toBe(second);
    expect(await turn(page, "ArrowLeft")).toBe(before);
  });

  test("the Book's first and last Screens stay put", async ({ page }) => {
    const curls = await countCurls(page);
    const first = await firstVisibleLine(page);
    await dragPage(page, { from: LEFT_EDGE, to: { x: 0.8, y: 0.5 } });
    await rest(page);
    expect(await firstVisibleLine(page)).toBe(first);

    await page.getByRole("button", { name: "Contents", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^.*Chapter \d+/ })
      .last()
      .click();
    await lineAfterTurn(page, first);
    await page.getByRole("slider", { name: "Page in chapter" }).press("End");
    const finish = page.getByRole("button", { name: "Mark as finished" });
    await expect(async () => {
      if (!(await finish.isVisible())) {
        await page.getByRole("button", { name: "Next screen" }).click();
      }
      await expect(finish).toBeVisible({ timeout: 700 });
    }).toPass();
    await rest(page);
    const last = await firstVisibleLine(page);
    const before = await curls();
    await dragPage(page, { from: RIGHT_EDGE, to: { x: 0.2, y: 0.5 } });
    await rest(page);
    expect(await firstVisibleLine(page)).toBe(last);
    expect(await curls()).toBe(before);
  });

  test("a drag to a chapter not ready yet turns as a swipe does", async ({ page }) => {
    // A Book opened on a chapter's first Screen has the Screen after ready, not the chapter before.
    await jumpToChapter2(page);
    await rest(page);
    const chapterStart = await firstVisibleLine(page);
    const curls = await countCurls(page);

    await dragPage(page, { from: LEFT_EDGE, to: { x: 0.6, y: 0.5 } });

    expect(await lineAfterTurn(page, chapterStart)).toBeLessThan(chapterStart);
    await rest(page);
    expect(await curls()).toBe(0);
  });

  test("a long press at the page's edge selects, its drag extends, and Highlights still open", async ({
    page,
  }) => {
    const curls = await countCurls(page);
    const before = await firstVisibleLine(page);
    const client = await page.context().newCDPSession(page);
    const middleOf = async (words: string) => {
      const box = await wordsBox(page, { line: 3, words });
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    // "Line" starts the row, well inside the zone a page is dragged from.
    const from = await middleOf("Line");
    const to = await middleOf("quick");
    const width = page.viewportSize()?.width ?? 0;
    expect(from.x).toBeLessThan(width / 4);

    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    await page.waitForTimeout(700);
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [to] });
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

    await swatch(selectionBar(page), "Green").click();
    await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(highlightBar(page)).toBeHidden();
    await page.touchscreen.tap(from.x, from.y);
    await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
    expect(await curls()).toBe(0);
    expect(await firstVisibleLine(page)).toBe(before);
  });

  test("with Fade, a drag from the edge is still a swipe", async ({ page }) => {
    await chooseInReader(page, "Fade");
    const curls = await countCurls(page);
    const before = await firstVisibleLine(page);

    await dragPage(page, { from: RIGHT_EDGE, to: { x: 0.75, y: 0.5 } });

    await lineAfterTurn(page, before);
    expect(await curls()).toBe(0);
  });

  test.describe("with reduced motion", () => {
    test.use({ reducedMotion: "reduce" });

    test("the page doesn't follow, and a swipe fades", async ({ page }) => {
      const curls = await countCurls(page);
      const before = await firstVisibleLine(page);

      await dragPage(page, { from: RIGHT_EDGE, to: { x: 0.75, y: 0.5 } });

      await lineAfterTurn(page, before);
      expect(await curls()).toBe(0);
    });
  });
});

test.describe("in a Spread", { tag: "@desktop" }, () => {
  test.use({ hasTouch: true });

  /** The lines on each Screen of the Spread showing. */
  async function spreadLines(page: Page) {
    const lines = await visibleLines(page);
    const area = await page.getByRole("main").boundingBox();
    if (!area) throw new Error("No reader");
    const middle = area.x + area.width / 2;
    return {
      left: lines.filter(({ x }) => x < middle).map(({ n }) => n),
      right: lines.filter(({ x }) => x > middle).map(({ n }) => n),
    };
  }

  /** The Spread, and the two after it, as Fade turns to them; ends back on the first, with Curl on. */
  async function threeSpreads(page: Page) {
    await importAndOpen(page);
    const first = await spreadLines(page);
    expect(first.left.length).toBeGreaterThan(0);
    expect(first.right.length).toBeGreaterThan(0);
    await turn(page, "ArrowRight");
    const second = await spreadLines(page);
    await turn(page, "ArrowRight");
    const third = await spreadLines(page);
    await turn(page, "ArrowLeft");
    await turn(page, "ArrowLeft");
    await chooseInReader(page, "Curl");
    await rest(page);
    return { first, second, third };
  }

  /** The leaf turning over: the copy of the Book drawn on its back. */
  const leaf = (page: Page) => page.locator("foliate-paginator[style*='matrix']");

  test("turns forward and back land on the right Spread", async ({ page }) => {
    const { first, second, third } = await threeSpreads(page);
    const curls = await countCurls(page);

    await page.keyboard.press("ArrowRight");
    await expect(leaf(page)).toBeVisible();
    await lineAfterTurn(page, first.left[0] ?? 0);
    await rest(page);
    expect(await spreadLines(page)).toEqual(second);
    await turn(page, "ArrowRight");
    expect(await spreadLines(page)).toEqual(third);
    await turn(page, "ArrowLeft");
    expect(await spreadLines(page)).toEqual(second);
    await turn(page, "ArrowLeft");
    expect(await spreadLines(page)).toEqual(first);
    expect(await curls()).toBe(4);
  });

  test("a finger turns the leaf over and back, and a short drag lets it fall back", async ({
    page,
  }) => {
    const { first, second } = await threeSpreads(page);
    const saved = await savedPosition(page);
    const curls = await countCurls(page);

    await dragPage(page, { from: RIGHT_EDGE, to: { x: 0.65, y: 0.5 } });
    await rest(page);
    expect(await spreadLines(page)).toEqual(first);
    expect(await savedPosition(page)).toBe(saved);

    const finger = await touch(page);
    await finger.down(RIGHT_EDGE);
    await finger.drag({ from: RIGHT_EDGE, to: { x: 0.4, y: 0.5 } });
    await expect(leaf(page)).toBeVisible();
    // Bound at the spine, the leaf folds on the right Screen alone.
    const frame = await page.getByTestId("page-frame").boundingBox();
    if (!frame) throw new Error("No page frame");
    const { width } = frame;
    // The last move may still be on its way to the page.
    await expect.poll(async () => (await fold(page)).top).toBeLessThan(width * 0.75);
    const { top, bottom } = await fold(page);
    expect(top).toBeCloseTo(bottom, 1);
    expect(top).toBeGreaterThan(width / 2);
    await finger.letGo();
    await lineAfterTurn(page, first.left[0] ?? 0);
    await rest(page);
    expect(await spreadLines(page)).toEqual(second);
    const savedAtSecond = await savedPosition(page);
    expect(savedAtSecond).not.toBe(saved);

    await dragPage(page, { from: LEFT_EDGE, to: { x: 0.35, y: 0.5 } });
    await rest(page);
    expect(await spreadLines(page)).toEqual(second);
    expect(await savedPosition(page)).toBe(savedAtSecond);

    await dragPage(page, { from: LEFT_EDGE, to: { x: 0.6, y: 0.5 } });
    await lineAfterTurn(page, second.left[0] ?? 0);
    await rest(page);
    expect(await spreadLines(page)).toEqual(first);
    expect(await curls()).toBe(4);
  });

  test("a leaf grabbed by its corner tilts, and lands on the right Spread", async ({ page }) => {
    const { first, second } = await threeSpreads(page);
    const finger = await touch(page);

    for (const [y, peeled] of [
      [0.88, "bottom"],
      [0.12, "top"],
    ] as const) {
      const corner = { x: 0.95, y };
      await finger.down(corner);
      await finger.drag({ from: corner, to: { x: 0.7, y } });
      await expect(leaf(page)).toBeVisible();
      // How much further over the grabbed corner is than the other one.
      const tilt = async () => {
        const { top, bottom } = await fold(page);
        return peeled === "bottom" ? top - bottom : bottom - top;
      };
      await expect.poll(tilt).toBeGreaterThan(20);
      await finger.letGo();
      await rest(page);
      expect(await spreadLines(page)).toEqual(first);
    }

    await dragPage(page, { from: { x: 0.95, y: 0.88 }, to: { x: 0.3, y: 0.88 } });
    await lineAfterTurn(page, first.left[0] ?? 0);
    await rest(page);
    expect(await spreadLines(page)).toEqual(second);
  });
});
