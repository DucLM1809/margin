import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { chooseFilesButton, isDesktop } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import { readFromDetail } from "./book-detail-page";
import { choose, textSizeStepper } from "./reading-controls";

// The phone artboards Reader, ReaderType, ReaderToc and StateBookOpening, below 768 px.

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");

const THEMES = ["Day", "Paper", "Night"] as const;

const topBar = (page: Page) => page.getByRole("banner");
const footer = (page: Page) => page.getByRole("contentinfo");
const pageFrame = (page: Page) => page.getByTestId("page-frame");
const textAndTheme = (page: Page) => page.getByRole("dialog", { name: "Text and theme" });
const contents = (page: Page) => page.getByRole("dialog", { name: "Contents" });
const slider = (page: Page) => page.getByRole("slider", { name: "Page in chapter" });
const centre = (page: Page) => page.getByRole("button", { name: /^(Hide|Show) reader controls$/ });

async function importBook(page: Page) {
  await page.goto("/library");
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();
  await (await chooser).setFiles(TIME_MACHINE);
  await page.getByRole("link", { name: "Go to library" }).click();
  await expect(page.getByRole("list", { name: "Books" }).getByRole("listitem")).toHaveCount(1);
}

async function openBook(page: Page) {
  await page.getByRole("link", { name: /The Time Machine/ }).click();
  await readFromDetail(page);
  await expect(footer(page)).toContainText("Page 1 of 178");
}

/** Open a sheet from its top bar button and wait for it to finish rising. */
async function openSheet(page: Page, button: "Contents" | "Text and theme") {
  await topBar(page).getByRole("button", { name: button, exact: true }).click();
  const sheet = button === "Contents" ? contents(page) : textAndTheme(page);
  await expect(sheet).toBeVisible();
  await sheet.evaluate((dialog) =>
    Promise.all(dialog.getAnimations().map((animation) => animation.finished)),
  );
  return sheet;
}

/** Jump to a chapter from the Contents sheet. */
async function goToChapter(page: Page, chapter: string) {
  const sheet = await openSheet(page, "Contents");
  await sheet.getByRole("button", { name: new RegExp(`^${chapter} `) }).click();
  await expect(sheet).toBeHidden();
}

async function pickTheme(page: Page, theme: (typeof THEMES)[number]) {
  const sheet = await openSheet(page, "Text and theme");
  await choose(page, { setting: "Theme", option: theme });
  await sheet.getByRole("button", { name: "Close text and theme" }).click();
  await expect(sheet).toBeHidden();
}

test.beforeEach(({ page }) => {
  test.skip(isDesktop(page), "The phone artboards");
});

test("the Book takes the whole Screen under the phone top bar and footer", async ({ page }) => {
  await importBook(page);
  await openBook(page);

  // No tab bar in the reader.
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await expect(topBar(page).getByRole("link", { name: "Library", exact: true })).toBeVisible();
  await expect(topBar(page)).toContainText("The Time Machine");
  await expect(topBar(page)).toContainText("H. G. Wells");
  for (const name of ["Search in book", "Contents", "Bookmark this screen", "Text and theme"]) {
    const button = topBar(page).getByRole("button", { name, exact: true });
    const box = await button.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }

  await expect(footer(page)).toContainText("0% of book");
  await expect(footer(page)).toContainText("1 of 1 in chapter");
  await expect(slider(page)).toHaveValue("1");
  await expect(footer(page).getByRole("button", { name: "Previous", exact: true })).toBeVisible();
  await expect(footer(page).getByRole("button", { name: "Next", exact: true })).toBeVisible();

  // No round turn buttons: Next screen and Previous screen are the page frame's thirds.
  const frame = await pageFrame(page).boundingBox();
  const next = await page.getByRole("button", { name: "Next screen" }).boundingBox();
  const previous = await page.getByRole("button", { name: "Previous screen" }).boundingBox();
  if (!frame || !next || !previous) throw new Error("No page frame or turn zones");
  expect(previous.x).toBe(frame.x);
  expect(next.x + next.width).toBeCloseTo(frame.x + frame.width, 0);
  expect(next.width).toBeCloseTo(frame.width / 3, 0);
  // The page frame spans the window.
  expect(frame.width).toBe(page.viewportSize()?.width);
});

test("the chrome lies over the page: hiding it keeps the Book where it is", async ({ page }) => {
  await importBook(page);
  await openBook(page);
  await goToChapter(page, "I");
  await expect(footer(page)).toContainText("Page 2 of 178");
  const before = await pageFrame(page).boundingBox();

  await centre(page).click();

  await expect(topBar(page)).toBeHidden();
  await expect(footer(page)).toBeHidden();
  expect(await pageFrame(page).boundingBox()).toEqual(before);
  // Under the chrome: the running head and the Page.
  await expect(page.getByText("The Time Machine, I", { exact: true })).toBeVisible();
  // The Page shows below the Book (the status beside it is for screen readers only).
  await expect(page.locator("p:not([role=status])", { hasText: /^Page 2 of 178$/ })).toBeVisible();

  await centre(page).click();

  await expect(topBar(page)).toBeVisible();
  await expect(footer(page)).toBeVisible();
  await expect(page.getByText("The Time Machine, I", { exact: true })).toHaveCount(0);
});

test("the footer's Previous and Next turn Screens, and its slider moves through the chapter", async ({
  page,
}) => {
  await importBook(page);
  await openBook(page);
  await goToChapter(page, "I");
  await expect(footer(page)).toContainText("1 of 16 in chapter");

  await footer(page).getByRole("button", { name: "Next", exact: true }).click();
  await expect(footer(page)).toContainText(/Page 2 of 178|Page 3 of 178/);
  await footer(page).getByRole("button", { name: "Previous", exact: true }).click();
  await expect(footer(page)).toContainText("Page 2 of 178");

  await slider(page).focus();
  // The last Page of the chapter: the Screen holding its start, which may begin on the Page before.
  await page.keyboard.press("End");
  await expect(footer(page)).toContainText(/(15|16) of 16 in chapter/);
  await expect(footer(page)).toContainText(/Page 1[67] of 178/);

  await page.keyboard.press("Home");
  await expect(footer(page)).toContainText("1 of 16 in chapter");
  await expect(footer(page)).toContainText("Page 2 of 178");
});

test("Text and theme is a bottom sheet that applies each control live and keeps the Reading position", async ({
  page,
}) => {
  await importBook(page);
  await openBook(page);
  await goToChapter(page, "II");
  await expect(footer(page)).toContainText("Page 18 of 178");
  // The reader itself, before the theme swatches that show each theme.
  const reader = page.locator("[data-reader-theme]").first();

  const sheet = await openSheet(page, "Text and theme");

  expect(await sheet.evaluate((dialog) => dialog.matches(":modal"))).toBe(true);
  await expect(sheet.getByRole("heading", { name: "Text and theme" })).toBeVisible();
  const box = await sheet.boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeCloseTo(page.viewportSize()?.height ?? 0, 0);

  await choose(page, { setting: "Theme", option: "Night" });
  await expect(reader).toHaveAttribute("data-reader-theme", "night");
  await choose(page, { setting: "Typeface", option: "Atkinson Hyperlegible" });
  await choose(page, { setting: "Line spacing", option: "Airy" });
  await choose(page, { setting: "Margins", option: "Wide" });
  await choose(page, { setting: "Page turn", option: "None" });
  await choose(page, { setting: "Text size", option: "22 px" });
  await expect(textSizeStepper(page).value).toHaveText("22 px");
  // Still open, over a Book laid out again at the same Page.
  await expect(sheet).toBeVisible();
  await expect(footer(page)).toContainText("Page 18 of 178");

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(topBar(page).getByRole("button", { name: "Text and theme" })).toBeFocused();
  await expect(footer(page)).toContainText("Page 18 of 178");
});

test("Contents jumps to a chapter; Bookmarks lists them, or says there are none", async ({
  page,
}) => {
  await importBook(page);
  await openBook(page);

  let sheet = await openSheet(page, "Contents");
  expect(await sheet.evaluate((dialog) => dialog.matches(":modal"))).toBe(true);
  await expect(sheet.getByRole("heading", { name: "The Time Machine" })).toBeVisible();
  await expect(sheet).toContainText("H. G. Wells, 18 chapters");
  const show = sheet.getByRole("group", { name: "Show" });
  await expect(show.getByRole("button", { name: "Chapters" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // The chapter being read is marked, and has the focus.
  await expect(sheet.locator("[aria-current='true']")).toContainText("Reading");
  await expect(sheet.locator("[aria-current='true']")).toBeFocused();

  await show.getByRole("button", { name: "Bookmarks" }).click();
  await expect(sheet).toContainText("No bookmarks yet");
  await expect(sheet).toContainText("Tap the bookmark icon while reading to save a page.");

  await show.getByRole("button", { name: "Chapters" }).click();
  await sheet.getByRole("button", { name: /^IV / }).click();
  await expect(sheet).toBeHidden();
  await expect(footer(page)).toContainText("Page 40 of 178");

  await topBar(page).getByRole("button", { name: "Bookmark this screen" }).click();
  await expect(topBar(page).getByRole("button", { name: "Bookmark this screen" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await goToChapter(page, "I");

  sheet = await openSheet(page, "Contents");
  await sheet
    .getByRole("group", { name: "Show" })
    .getByRole("button", { name: "Bookmarks" })
    .click();
  const bookmark = sheet.getByRole("region", { name: "Bookmarks" }).getByRole("button");
  await expect(bookmark).toHaveCount(1);
  await expect(bookmark).toContainText("IV · Page 40");
  await bookmark.click();
  await expect(sheet).toBeHidden();
  await expect(footer(page)).toContainText("Page 40 of 178");
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("sheets rise without animation and Pages turn with None", async ({ page }) => {
    await importBook(page);
    await openBook(page);
    await goToChapter(page, "I");

    for (const button of ["Contents", "Text and theme"] as const) {
      await topBar(page).getByRole("button", { name: button, exact: true }).click();
      const sheet = button === "Contents" ? contents(page) : textAndTheme(page);
      await expect(sheet).toBeVisible();
      expect(await sheet.evaluate((dialog) => dialog.getAnimations().length)).toBe(0);
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
    }

    // Fade, the default Page turn, gives way to None: the Screen changes at once.
    // Two Screens, as a phone's Screen may hold less than a Page.
    for (let turn = 0; turn < 2; turn++) {
      await page.getByRole("button", { name: "Next screen" }).click();
      expect(
        await pageFrame(page).evaluate((frame) => frame.getAnimations({ subtree: true }).length),
      ).toBe(0);
    }
    await expect(footer(page)).not.toContainText("Page 2 of 178");
  });
});

test("the Book opening state shows the cover, where it opens and a bar", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "slows the CPU through the Chrome DevTools Protocol");
  await importBook(page);
  await page.getByRole("link", { name: /The Time Machine/ }).click();
  // Slow enough to see the pages being laid out.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 30 });

  await readFromDetail(page);

  await expect(page.getByRole("heading", { name: "Opening The Time Machine" })).toBeVisible();
  await expect(page.getByText("Chapter 2, page 1 of 178")).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Laying out pages" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Library", exact: true })).toBeVisible();
  await expectNoSeriousAxeIssues(page);

  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await expect(page.getByRole("heading", { name: "Opening The Time Machine" })).toBeHidden({
    timeout: 30_000,
  });
  await expect(footer(page)).toContainText("Page 1 of 178");
});

test("axe-core finds no serious issues on the phone reader, its sheets and states, in each theme", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await importBook(page);
  await openBook(page);
  await goToChapter(page, "I");

  for (const theme of THEMES) {
    await pickTheme(page, theme);
    await expectNoSeriousAxeIssues(page);

    await centre(page).click();
    await expect(topBar(page)).toBeHidden();
    await expectNoSeriousAxeIssues(page);
    await centre(page).click();
    await expect(topBar(page)).toBeVisible();

    await openSheet(page, "Text and theme");
    await expectNoSeriousAxeIssues(page);
    await page.keyboard.press("Escape");

    const sheet = await openSheet(page, "Contents");
    await expectNoSeriousAxeIssues(page);
    await sheet
      .getByRole("group", { name: "Show" })
      .getByRole("button", { name: "Bookmarks" })
      .click();
    await expect(sheet).toContainText("No bookmarks yet");
    await expectNoSeriousAxeIssues(page);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  }
});
