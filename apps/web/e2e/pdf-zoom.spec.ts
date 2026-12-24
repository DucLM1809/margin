import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { isDesktop } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import { importAndOpen, NUMBERED } from "./library";
import { dominant, pixelsIn } from "./pixels";
import { footer, turnPage } from "./reader-page";
import { choose } from "./reading-controls";

/** 15 Pages, A5. */
const TEXT_PDF = path.resolve(import.meta.dirname, "../../../fixtures/pdf/text-with-outline.pdf");

interface Spot {
  x: number;
  y: number;
}

const pageFrame = (page: Page) => page.getByTestId("page-frame");

/** Measured in one go: a Page's canvas is swapped for a sharper one once the zoom rests. */
function boxOf(page: Page, target: "frame" | "sheet") {
  return pageFrame(page).evaluate((frame, wanted) => {
    const element = wanted === "frame" ? frame : frame.querySelector("[data-page] canvas");
    if (!element) throw new Error(`No ${wanted}`);
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  }, target);
}

/** Follows how much larger than now the Page is shown. */
async function zoomFrom(page: Page) {
  const { width } = await boxOf(page, "sheet");
  return async () => (await boxOf(page, "sheet")).width / width;
}

const expectPage = (page: Page, number: number) =>
  expect(footer(page)).toContainText(`Page ${number} of 15`);

/** The spot of the first Page shown under a point of the window, as shares of the Page. */
async function underPoint(page: Page, at: Spot): Promise<Spot> {
  const sheet = await boxOf(page, "sheet");
  return { x: (at.x - sheet.x) / sheet.width, y: (at.y - sheet.y) / sheet.height };
}

/** A real touch, through Chromium's input: Playwright's own touchscreen only taps. */
async function fingers(page: Page) {
  const frame = await boxOf(page, "frame");
  const client = await page.context().newCDPSession(page);
  const inWindow = ({ x, y }: Spot) => ({
    x: frame.x + frame.width * x,
    y: frame.y + frame.height * y,
  });
  const send = (type: "touchStart" | "touchMove" | "touchEnd", spots: Spot[]) =>
    client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: spots.map((spot, id) => ({ ...inWindow(spot), id })),
    });
  /** Move the fingers that are down, in small steps. */
  const move = async ({ from, to }: { from: Spot[]; to: Spot[] }) => {
    const steps = 8;
    for (let step = 1; step <= steps; step++) {
      await send(
        "touchMove",
        from.map((start, index) => {
          const end = to[index] ?? start;
          return {
            x: start.x + ((end.x - start.x) * step) / steps,
            y: start.y + ((end.y - start.y) * step) / steps,
          };
        }),
      );
    }
  };
  return {
    inWindow,
    down: (...spots: Spot[]) => send("touchStart", spots),
    move,
    /** Lift every finger but those named. */
    lift: (...left: Spot[]) => send("touchEnd", left),
    async drag({ from, to }: { from: Spot; to: Spot }) {
      await send("touchStart", [from]);
      await move({ from: [from], to: [to] });
      await send("touchEnd", []);
    },
    async pinch({ from, to }: { from: [Spot, Spot]; to: [Spot, Spot] }) {
      await send("touchStart", [from[0]]);
      await send("touchStart", from);
      await move({ from, to });
      await send("touchEnd", []);
    },
  };
}

const MIDDLE = 0.5;
/** Two fingers moving from a fifth to three fifths of the width apart: three times as far. */
const SPREAD_OUT: { from: [Spot, Spot]; to: [Spot, Spot] } = {
  from: [
    { x: 0.4, y: MIDDLE },
    { x: 0.6, y: MIDDLE },
  ],
  to: [
    { x: 0.2, y: MIDDLE },
    { x: 0.8, y: MIDDLE },
  ],
};
const SWIPE_ON = { from: { x: 0.9, y: MIDDLE }, to: { x: 0.1, y: MIDDLE } };
const SWIPE_BACK = { from: SWIPE_ON.to, to: SWIPE_ON.from };

test(
  "a pinch zooms, swipes pan to the page's edge, the next one turns, and zoom resets",
  { tag: "@phone" },
  async ({ page }) => {
    await importAndOpen(page, TEXT_PDF);
    await turnPage(page);
    await expectPage(page, 2);
    const zoom = await zoomFrom(page);
    const hand = await fingers(page);

    await hand.pinch(SPREAD_OUT);
    expect(await zoom()).toBeCloseTo(3, 1);

    // From the middle, one swipe moves the page and doesn't reach its edge.
    const before = await boxOf(page, "sheet");
    await hand.drag(SWIPE_ON);
    const moved = await boxOf(page, "sheet");
    const frame = await boxOf(page, "frame");
    expect(moved.x - before.x).toBeCloseTo(-0.8 * frame.width, 0);
    // The second reaches the edge, and stops there though it goes on further.
    await hand.drag(SWIPE_ON);
    const right = async () => {
      const sheet = await boxOf(page, "sheet");
      return sheet.x + sheet.width - (frame.x + frame.width);
    };
    expect(await right()).toBeCloseTo(0, 0);
    // At the side edge, the page still moves up and down.
    await hand.drag({ from: { x: 0.5, y: 0.7 }, to: { x: 0.5, y: 0.5 } });
    expect((await boxOf(page, "sheet")).y).toBeLessThan(moved.y - 50);
    await expectPage(page, 2);

    await hand.drag(SWIPE_ON);
    await expectPage(page, 3);
    await expect.poll(zoom).toBeCloseTo(1, 2);

    // Back, the same way.
    await hand.pinch(SPREAD_OUT);
    await hand.drag(SWIPE_BACK);
    await hand.drag(SWIPE_BACK);
    await expectPage(page, 3);
    await hand.drag(SWIPE_BACK);
    await expectPage(page, 2);
    await expect.poll(zoom).toBeCloseTo(1, 2);
    // Whole again, a swipe turns at once.
    await hand.drag(SWIPE_ON);
    await expectPage(page, 3);
  },
);

test(
  "a pinch zooms around the fingers and follows them, and never turns or taps",
  { tag: "@phone" },
  async ({ page }) => {
    await importAndOpen(page, TEXT_PDF);
    await turnPage(page);
    const zoom = await zoomFrom(page);
    const hand = await fingers(page);
    const between = hand.inWindow({ x: 0.4, y: 0.45 });
    const spot = await underPoint(page, between);

    // It starts as a swipe that would turn; the second finger makes it a pinch.
    await hand.down({ x: 0.7, y: 0.4 });
    await hand.move({ from: [{ x: 0.7, y: 0.4 }], to: [{ x: 0.3, y: 0.4 }] });
    const from = [
      { x: 0.3, y: 0.4 },
      { x: 0.5, y: 0.5 },
    ];
    await hand.down(...from);
    const to = [
      { x: 0.2, y: 0.35 },
      { x: 0.6, y: 0.55 },
    ];
    await hand.move({ from, to });
    // The browser delivers a move with its next frame.
    await expect.poll(zoom).toBeCloseTo(2, 1);
    const kept = await underPoint(page, between);
    expect(kept.x).toBeCloseTo(spot.x, 1);
    expect(kept.y).toBeCloseTo(spot.y, 1);

    // One finger lifted, the other moves the page.
    const [first = SWIPE_ON.from] = to;
    await hand.lift(first);
    const before = await boxOf(page, "sheet");
    await hand.move({ from: [first], to: [{ x: first.x - 0.1, y: first.y }] });
    await hand.lift();
    expect((await boxOf(page, "sheet")).x).toBeLessThan(before.x - 20);

    // Pinched right in, no further than whole: still the same Page, its controls as they were.
    await hand.pinch({ from: SPREAD_OUT.to, to: SPREAD_OUT.from });
    expect(await zoom()).toBeCloseTo(1, 2);
    await expectPage(page, 2);
    await expect(page.getByRole("button", { name: "Hide reader controls" })).toBeVisible();
    expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
  },
);

test(
  "taps on a zoomed page still turn it, or hide the controls",
  { tag: "@phone" },
  async ({ page }) => {
    await importAndOpen(page, TEXT_PDF);
    const zoom = await zoomFrom(page);
    const hand = await fingers(page);
    await hand.pinch(SPREAD_OUT);

    const middle = hand.inWindow({ x: 0.5, y: 0.5 });
    await page.touchscreen.tap(middle.x, middle.y);
    await expect(page.getByRole("button", { name: "Show reader controls" })).toBeVisible();
    await page.touchscreen.tap(middle.x, middle.y);
    expect(await zoom()).toBeCloseTo(3, 1);

    const side = hand.inWindow({ x: 0.9, y: 0.5 });
    await page.touchscreen.tap(side.x, side.y);
    await expectPage(page, 2);
    await expect.poll(zoom).toBeCloseTo(1, 2);
  },
);

test("zooms, pans, turns and resets from the keyboard alone", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);
  await turnPage(page);
  const at = isDesktop(page) ? 3 : 2;
  const step = isDesktop(page) ? 2 : 1;
  const zoom = await zoomFrom(page);

  await expect(page.getByRole("main")).toHaveAccessibleDescription(/Plus zooms in/);
  await page.keyboard.press("+");
  expect(await zoom()).toBeCloseTo(1.25, 2);
  await page.keyboard.press("-");
  expect(await zoom()).toBeCloseTo(1, 2);
  // No further out than whole.
  await page.keyboard.press("-");
  expect(await zoom()).toBeCloseTo(1, 2);
  for (let press = 0; press < 12; press++) await page.keyboard.press("=");
  expect(await zoom()).toBeCloseTo(4, 1);
  await page.keyboard.press("0");
  expect(await zoom()).toBeCloseTo(1, 2);

  for (let press = 0; press < 3; press++) await page.keyboard.press("+");
  const zoomed = await boxOf(page, "sheet");
  await page.keyboard.press("ArrowDown");
  expect((await boxOf(page, "sheet")).y).toBeLessThan(zoomed.y - 50);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  expect((await boxOf(page, "sheet")).x).toBeLessThan(zoomed.x - 50);

  // Held down, the key stops at the edge.
  for (let repeat = 0; repeat < 30; repeat++) await page.keyboard.down("ArrowRight");
  const edge = await boxOf(page, "sheet");
  expect(await zoom()).toBeGreaterThan(1.9);
  await expectPage(page, at);
  await page.keyboard.up("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  expect((await boxOf(page, "sheet")).x).toBeGreaterThan(edge.x + 50);
  await page.keyboard.press("ArrowRight");
  await expectPage(page, at);

  await page.keyboard.press("ArrowRight");
  await expectPage(page, at + step);
  await expect.poll(zoom).toBeCloseTo(1, 2);
});

test(
  "a trackpad pinch zooms around the pointer, two fingers pan, and neither turns",
  { tag: "@desktop" },
  async ({ page }) => {
    await importAndOpen(page, TEXT_PDF);
    const zoom = await zoomFrom(page);
    const frame = await boxOf(page, "frame");
    const pointer = { x: frame.x + frame.width * 0.3, y: frame.y + frame.height * 0.4 };
    await page.mouse.move(pointer.x, pointer.y);
    const spot = await underPoint(page, pointer);

    // Whole, two fingers do nothing.
    await page.mouse.wheel(300, 300);
    // As browsers send a pinch.
    await page.keyboard.down("Control");
    for (let turn = 0; turn < 7; turn++) await page.mouse.wheel(0, -10);
    await page.keyboard.up("Control");
    await expect.poll(zoom).toBeCloseTo(2, 1);
    const kept = await underPoint(page, pointer);
    // Not to the pixel: the page keeps to the middle until it is wider than the Screen.
    expect(kept.x).toBeCloseTo(spot.x, 1);
    expect(kept.y).toBeCloseTo(spot.y, 1);
    expect(await page.evaluate(() => [window.visualViewport?.scale, window.innerWidth])).toEqual([
      1, 1440,
    ]);

    const before = await boxOf(page, "sheet");
    await page.mouse.wheel(100, 60);
    await expect.poll(async () => (await boxOf(page, "sheet")).x).toBeCloseTo(before.x - 100, 0);
    expect((await boxOf(page, "sheet")).y).toBeCloseTo(before.y - 60, 0);
    for (let turn = 0; turn < 8; turn++) await page.mouse.wheel(500, 0);
    await expectPage(page, 1);
    expect(await zoom()).toBeCloseTo(2, 1);
    await page.keyboard.press("0");

    // As Safari on a Mac sends it.
    await page.getByRole("button", { name: "Hide reader controls" }).evaluate((overlay) => {
      for (const [type, scale] of [
        ["gesturestart", 1],
        ["gesturechange", 1.2],
        ["gesturechange", 1.5],
      ] as const) {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true });
        overlay.dispatchEvent(Object.assign(event, { scale }));
      }
    });
    expect(await zoom()).toBeCloseTo(1.5, 2);
  },
);

test("draws the zoomed page sharp, inverted at Night, and at its own size again once turned", async ({
  page,
}) => {
  await importAndOpen(page, TEXT_PDF);
  await turnPage(page);
  await page.getByRole("button", { name: "Text and theme" }).click();
  await choose(page, { setting: "Theme", option: "Night" });
  await page.keyboard.press("Escape");
  /** Canvas pixels for each pixel of the display. */
  const density = () =>
    pageFrame(page).evaluate((frame) => {
      const canvas = frame.querySelector<HTMLCanvasElement>("[data-page] canvas");
      if (!canvas) throw new Error("No sheet");
      return canvas.width / canvas.getBoundingClientRect().width / window.devicePixelRatio;
    });
  await expect.poll(density).toBeCloseTo(1, 1);

  for (let press = 0; press < 3; press++) await page.keyboard.press("+");
  expect(await density()).toBeLessThan(0.6);
  await expect.poll(density).toBeCloseTo(1, 1);
  const frame = await boxOf(page, "frame");
  const middle = {
    x: frame.x + frame.width * 0.3,
    y: frame.y + frame.height * 0.3,
    width: frame.width * 0.4,
    height: frame.height * 0.4,
  };
  expect(dominant(await pixelsIn(page, middle))).toEqual({ r: 0, g: 0, b: 0 });
  await expectNoSeriousAxeIssues(page);

  await page.keyboard.press("PageDown");
  await expectPage(page, isDesktop(page) ? 5 : 3);
  await page.keyboard.press("PageUp");
  await expectPage(page, isDesktop(page) ? 3 : 2);
  await expect.poll(density).toBeCloseTo(1, 1);
});

test("keeps the zoom and its place when the window changes size", async ({ page }) => {
  await importAndOpen(page, TEXT_PDF);
  await turnPage(page);
  const size = page.viewportSize();
  if (!size) throw new Error("No viewport");
  for (let press = 0; press < 4; press++) await page.keyboard.press("+");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  const inMiddle = async () => {
    const frame = await boxOf(page, "frame");
    return underPoint(page, { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 });
  };
  const before = await inMiddle();
  const { width } = await boxOf(page, "sheet");

  await page.setViewportSize({ width: size.width - 40, height: size.height - 120 });

  await expect.poll(async () => (await boxOf(page, "sheet")).width).toBeLessThan(width - 10);
  const frame = await boxOf(page, "frame");
  expect((await boxOf(page, "sheet")).height).toBeGreaterThan(frame.height);
  const after = await inMiddle();
  expect(after.x).toBeCloseTo(before.x, 1);
  expect(after.y).toBeCloseTo(before.y, 1);
});

test("leaves an EPUB to the browser's own zoom, its arrow keys to Page turns", async ({ page }) => {
  await importAndOpen(page, NUMBERED);
  const overlay = page.getByRole("button", { name: "Hide reader controls" }).locator("..");
  await expect(overlay).toHaveCSS("touch-action", "pinch-zoom");
  const prevented = await overlay.evaluate((element) => {
    const wheel = new WheelEvent("wheel", { deltaY: -50, ctrlKey: true, cancelable: true });
    return !element.dispatchEvent(wheel);
  });
  expect(prevented).toBe(false);
  await page.keyboard.press("+");
  await turnPage(page);
});
