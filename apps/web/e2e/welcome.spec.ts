import { chromium, expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chooseFilesButton, isDesktop } from "./app-layout";
import { expectDecorativeArtwork, holdSplash, skipIntro } from "./first-launch";
import { expectNoSeriousAxeIssues } from "./axe";

const NO_COVER = path.resolve(
  import.meta.dirname,
  "../../../fixtures/epub/synthetic/no-cover.epub",
);

/** The art panel (520 px) and text column (480 px) sit side by side from here (welcome.tsx). */
const WELCOME_COLUMNS_MIN_WIDTH = 1_000;

const welcomeHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Your books, read your way" });
const libraryHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Library" });

/**
 * Distinct copies of a small EPUB: each gets its own zip comment, so its
 * content hash differs and the library takes it as a new Book.
 */
function epubCopies(count: number) {
  const original = readFileSync(NO_COVER);
  // The end-of-central-directory record closes the zip; its last field is the comment length.
  const end = original.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || original.readUInt16LE(end + 20) !== 0) throw new Error("Unexpected zip");
  return Array.from({ length: count }, (_, i) => {
    const comment = Buffer.from(`copy ${i}`);
    const copy = Buffer.concat([original, comment]);
    copy.writeUInt16LE(comment.length, end + 20);
    return { name: `copy-${i}.epub`, mimeType: "application/epub+zip", buffer: copy };
  });
}

test("the first launch goes from the splash to the welcome", async ({ page }) => {
  await page.goto("/");
  await skipIntro(page);

  await expect(page).toHaveURL("/welcome");
  await expect(welcomeHeading(page)).toBeVisible();
  await expect(page.getByRole("link", { name: "Add your first book" })).toBeVisible();
  await expect(page.getByRole("link", { name: "I already have a library" })).toBeVisible();
});

test(
  "from 768 px the first launch goes straight to the welcome, with no intro",
  { tag: "@desktop" },
  async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveURL("/welcome");
    await expect(welcomeHeading(page)).toBeVisible();
    await expect(page.getByRole("link", { name: "Skip" })).toHaveCount(0);
  },
);

// The phone Welcome draws covers instead (phone-intro.spec.ts).
test(
  "the welcome shows its illustration, wordmark and tagline, and no footnote",
  { tag: "@desktop" },
  async ({ page }) => {
    await page.goto("/");
    await expect(welcomeHeading(page)).toBeVisible();

    await expect(
      page.getByRole("heading", { level: 1, name: "Your books, read your way.", exact: true }),
    ).toBeVisible();
    await expectDecorativeArtwork(page);
    const main = page.getByRole("main");
    await expect(main.getByText("Margin", { exact: true })).toBeVisible();
    await expect(main.getByText("with room in the margin")).toBeVisible();
    await expect(main.getByText(/DRM-free EPUBs\. They stay on this device/)).toBeVisible();
    await expect(page.getByText("Works with DRM-free EPUB 2, EPUB 3 and PDF files")).toHaveCount(0);
  },
);

// A desktop window narrower than both columns stacks them.
for (const width of [800, 1440]) {
  test.describe(`at ${width} px`, { tag: "@desktop" }, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the welcome sets its illustration beside the text on wide windows, above it on narrow", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(welcomeHeading(page)).toBeVisible();
      await expectDecorativeArtwork(page);

      const artwork = await page.locator("img").boundingBox();
      const heading = await welcomeHeading(page).boundingBox();
      if (!artwork || !heading) throw new Error("Welcome not laid out");
      if (width >= WELCOME_COLUMNS_MIN_WIDTH) {
        expect(artwork.x + artwork.width).toBeLessThanOrEqual(heading.x);
      } else {
        expect(artwork.y + artwork.height).toBeLessThanOrEqual(heading.y);
      }
    });
  });
}

test(
  "the welcome and splash artwork show with the network off after one visit",
  { tag: "@desktop" },
  async ({ page, context }) => {
    await page.goto("/");
    await expect(welcomeHeading(page)).toBeVisible();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

    await context.setOffline(true);
    await page.goto("/welcome");
    await expect(welcomeHeading(page)).toBeVisible();
    await expectDecorativeArtwork(page);

    await holdSplash(page);
    await page.goto("/");
    await expect(page.getByRole("status")).toHaveText("Opening your library");
    await expectDecorativeArtwork(page);
  },
);

test("later launches skip the welcome and open the library", async ({ page }) => {
  await page.goto("/");
  await skipIntro(page);
  await expect(welcomeHeading(page)).toBeVisible();

  await page.goto("/");

  await expect(page).toHaveURL("/library");
  await expect(libraryHeading(page)).toBeVisible();
});

test("“Add your first book” leads to the empty library with import options", async ({ page }) => {
  await page.goto("/");
  await skipIntro(page);

  await page.getByRole("link", { name: "Add your first book" }).click();

  await expect(page).toHaveURL("/library");
  await expect(page.getByText("No books yet")).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: isDesktop(page) ? "Drop EPUB or PDF files here" : "Add books",
    }),
  ).toBeVisible();
  await expect(chooseFilesButton(page)).toBeVisible();
});

test("the splash leaves when the library has loaded, not on a timer", async ({ page }) => {
  // Hold the library's file storage until the test lets it go.
  await page.addInitScript(() => {
    const getDirectory = navigator.storage.getDirectory.bind(navigator.storage);
    const released = new Promise((resolve) => {
      window.addEventListener("release-storage", resolve, { once: true });
    });
    navigator.storage.getDirectory = async () => {
      await released;
      return getDirectory();
    };
  });
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("Opening your library");

  // Longer than any splash timer would run.
  await page.waitForTimeout(2_000);
  await expect(page.getByRole("status")).toHaveText("Opening your library");
  await expect(welcomeHeading(page)).toHaveCount(0);

  await page.evaluate(() => window.dispatchEvent(new Event("release-storage")));
  await skipIntro(page);

  await expect(welcomeHeading(page)).toBeVisible();
  await expect(page.getByText("Opening your library")).toHaveCount(0);
});

test("a cold start reaches a library of 100 Books within 1.5 s", async ({
  baseURL,
  viewport,
}, testInfo) => {
  test.setTimeout(180_000);
  // One browser profile across two launches, so the second starts cold: a new
  // browser process with the library and the service worker already installed.
  const profile = testInfo.outputPath("profile");
  const launch = () =>
    chromium.launchPersistentContext(profile, { ...(baseURL ? { baseURL } : {}), viewport });

  const first = await launch();
  const setup = await first.newPage();
  await setup.goto("/library");
  const chooser = setup.waitForEvent("filechooser");
  await chooseFilesButton(setup).click();
  await (await chooser).setFiles(epubCopies(100));
  await expect(setup.getByRole("status").filter({ hasText: "100 of 100 books added" })).toBeVisible(
    { timeout: 150_000 },
  );
  await setup.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await first.close();

  const second = await launch();
  try {
    const page = await second.newPage();
    await page.goto("/");

    // Milliseconds from the start of the navigation to the library on screen.
    const shown = await page.waitForFunction(
      () => document.querySelector("h1")?.textContent === "Library" && performance.now(),
      undefined,
      { polling: "raf" },
    );
    await expect(page).toHaveURL("/library");
    await expect(page.getByRole("list", { name: "Books" }).getByRole("listitem")).toHaveCount(100);
    expect(await shown.jsonValue()).toBeLessThanOrEqual(1_500);
  } finally {
    await second.close();
  }
});

test("the welcome has no serious accessibility issues", async ({ page }) => {
  await page.goto("/");
  await skipIntro(page);
  await expect(welcomeHeading(page)).toBeVisible();

  await expectNoSeriousAxeIssues(page);
});

test("the welcome fits the window without sideways scrolling", async ({ page }) => {
  await page.goto("/");
  await skipIntro(page);
  await expect(welcomeHeading(page)).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
