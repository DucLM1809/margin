import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { expectNoSeriousAxeIssues } from "./axe";
import { readFromDetail } from "./book-detail-page";
import { lastLink, newAddress } from "./mail-sink";
import {
  dragOver,
  highlight,
  highlightBar,
  noteField,
  noteMarker,
  selectionBar,
  swatch,
  tap,
} from "./highlighting";
import { NUMBERED } from "./library";
import { chooseFilesButton, DESKTOP_MIN_WIDTH, isDesktop } from "./app-layout";
import { skipIntro } from "./first-launch";

// The cross-cutting quality checks over every screen, sheet and popover in
// Phases 1 to 3:
// axe-core, layout from 360 px to the desktop artboards, and a keyboard-only pass.

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/epub");
const TIME_MACHINE = path.join(FIXTURES, "h-g-wells_the-time-machine.epub");
const NO_COVER = path.join(FIXTURES, "synthetic/no-cover.epub");
const DRM = path.join(FIXTURES, "synthetic/drm.epub");

/** Phone width, and both ends of the desktop artboards' range. */
const WIDTHS = [360, 1280, 1440] as const;

const books = (page: Page) => page.getByRole("list", { name: "Books" });
const footer = (page: Page) => page.getByRole("contentinfo");

async function chooseFiles(page: Page, files: string[]) {
  const chooser = page.waitForEvent("filechooser");
  await chooseFilesButton(page).click();
  await (await chooser).setFiles(files);
}

/** Import files from the empty library and wait for the queue to finish. */
async function importBooks(page: Page, files: string[]) {
  await page.goto("/library");
  await chooseFiles(page, files);
  await expect(page.getByText(/^\d+ of \d+ books? added$/)).toBeVisible();
}

/** Import the numbered-lines Book, open it, and highlight a passage with a Note on it. */
async function highlightWithNote(page: Page) {
  await importBooks(page, [NUMBERED]);
  await page.getByRole("link", { name: "Go to library" }).click();
  await openBook(page, "Numbered Lines");
  await highlight(page, { line: 2, words: "quick brown fox", colour: "Green" });
  await tap(page, { line: 2, words: "quick brown fox" });
  await highlightBar(page).getByRole("button", { name: "Note" }).click();
  await noteField(page, "quick brown fox").fill("Every letter, once.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(noteField(page, "quick brown fox")).toBeHidden();
  await page.keyboard.press("Escape");
}

/** From the reader, a Book's detail page, through its grid card in the library. */
async function openDetail(page: Page, title: string) {
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await books(page).getByRole("listitem").filter({ hasText: title }).getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

async function openBook(page: Page, title: string) {
  await books(page).getByRole("listitem").filter({ hasText: title }).getByRole("link").click();
  await readFromDetail(page);
  await expect(footer(page)).toContainText("Page ");
}

/**
 * Elements that should be visible but stick out past the window's sides,
 * other than inside something that scrolls or clips them on purpose.
 */
function elementsOutsideWindow(): string[] {
  const clipsSideways = (element: Element) => getComputedStyle(element).overflowX !== "visible";
  const insideClipper = (element: Element) => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent === document.body || parent === document.documentElement) return false;
      if (clipsSideways(parent)) return true;
    }
    return false;
  };
  return [...document.querySelectorAll("a, button, input, h1, h2, h3, p, li, label")]
    .filter((element) => element.checkVisibility({ visibilityProperty: true }))
    .filter((element) => {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      return rect.left < -1 || rect.right > window.innerWidth + 1;
    })
    .filter((element) => !insideClipper(element))
    .map((element) => `${element.localName}: ${(element.textContent ?? "").trim().slice(0, 40)}`);
}

/**
 * Mark every control a keyboard user must reach with Tab; returns how many.
 * While a modal dialog (a bottom sheet) is open, only its own: the page behind it is inert.
 */
function markTabStops(): number {
  const selector =
    "a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex='-1'])";
  const radiosSeen = new Set<string>();
  const scope = document.querySelector("dialog:modal") ?? document;
  const stops = [...scope.querySelectorAll<HTMLElement>(selector)].filter((element) => {
    if (element.tabIndex < 0 || element.closest("[inert]")) return false;
    if ("disabled" in element && element.disabled === true) return false;
    if (element instanceof HTMLInputElement && element.type === "radio") {
      // A radio group is one Tab stop: its checked radio, or its first.
      const group = element.name;
      if (radiosSeen.has(group)) return false;
      const checked = document.querySelector(`input[type='radio'][name='${group}']:checked`);
      if (checked && checked !== element) return false;
      radiosSeen.add(group);
      // A hidden radio shows its state, and its focus, through its label.
      return (element.closest("label") ?? element).checkVisibility({ visibilityProperty: true });
    }
    return element.checkVisibility({ visibilityProperty: true });
  });
  for (const element of document.querySelectorAll("[data-tab-stop]")) {
    element.removeAttribute("data-tab-stop");
    element.removeAttribute("data-tab-label");
  }
  stops.forEach((element, index) => {
    element.setAttribute("data-tab-stop", String(index));
    element.setAttribute(
      "data-tab-label",
      element.getAttribute("aria-label") ??
        (element.closest("label") ?? element).textContent?.trim().slice(0, 40) ??
        element.localName,
    );
  });
  return stops.length;
}

/**
 * The focused control, if it is a marked Tab stop, and whether its focus ring
 * is a solid outline at least 2 px wide (on it, or on the label showing it)
 * that nothing around it clips.
 */
function focusedStop(): { stop: number; label: string; ring: boolean } | null {
  const focused = document.activeElement;
  const stop = focused?.getAttribute("data-tab-stop");
  if (!focused || stop === null || stop === undefined) return null;
  const label = focused.getAttribute("data-tab-label") ?? focused.localName;

  // A control drawn invisibly (a radio over its label) shows focus on its label.
  const ringed = focused.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    ? focused
    : focused.closest("label");
  if (!ringed) return { stop: Number(stop), label, ring: false };
  const style = getComputedStyle(ringed);
  const hasRing =
    style.outlineStyle !== "none" &&
    parseFloat(style.outlineWidth) >= 2 &&
    style.outlineColor !== "rgba(0, 0, 0, 0)" &&
    style.outlineColor !== "transparent";
  if (!hasRing) return { stop: Number(stop), label, ring: false };

  // The ring reaches outlineOffset + outlineWidth past the border box; any
  // ancestor that clips its overflow must leave room for it.
  const reach = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
  const rect = ringed.getBoundingClientRect();
  const ring = {
    left: rect.left - reach,
    right: rect.right + reach,
    top: rect.top - reach,
    bottom: rect.bottom + reach,
  };
  for (let parent = ringed.parentElement; parent; parent = parent.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(parent);
    const box = parent.getBoundingClientRect();
    const clipsX = overflowX !== "visible";
    const clipsY = overflowY !== "visible";
    const isRoot = parent === document.documentElement || parent === document.body;
    const outX =
      ring.left < (isRoot ? 0 : box.left) - 0.5 ||
      ring.right > (isRoot ? innerWidth : box.right) + 0.5;
    const outY =
      ring.top < (isRoot ? 0 : box.top) - 0.5 ||
      ring.bottom > (isRoot ? innerHeight : box.bottom) + 0.5;
    if (!isRoot && ((clipsX && outX) || (clipsY && outY))) {
      return { stop: Number(stop), label, ring: false };
    }
  }
  return { stop: Number(stop), label, ring: true };
}

/** Tab through the page from the top: every control is reached, each with its 2 px focus ring. */
async function expectKeyboardReachable(page: Page) {
  const count = await page.evaluate(markTabStops);
  expect(count, "controls on the page").toBeGreaterThan(0);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  const reached = new Set<number>();
  const unringed = new Set<string>();
  for (let press = 0; press < count * 2 + 10 && reached.size < count; press++) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(focusedStop);
    if (!focused) continue;
    reached.add(focused.stop);
    if (!focused.ring) unringed.add(focused.label);
  }
  const missed = await page.evaluate(
    (seen) =>
      [...document.querySelectorAll("[data-tab-stop]")]
        .filter((element) => !seen.includes(Number(element.getAttribute("data-tab-stop"))))
        .map((element) => element.getAttribute("data-tab-label") ?? element.localName),
    [...reached],
  );
  expect(missed, "controls Tab never reaches").toEqual([]);
  expect([...unringed], "controls without a visible 2 px focus ring").toEqual([]);
}

/** Every quality check on the page as it stands; `keyboard: false` for a screen with no controls. */
async function expectPassesQualityChecks(page: Page, { keyboard = true } = {}) {
  // A sheet rising into place is still fading in; check it where it settles.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => {})),
    ),
  );
  await expectNoSeriousAxeIssues(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, "sideways scrolling").toBeLessThanOrEqual(0);
  expect(await page.evaluate(elementsOutsideWindow), "content past the window's sides").toEqual([]);
  if (keyboard) await expectKeyboardReachable(page);
}

for (const width of WIDTHS) {
  // These tests set their own widths, so they run once, not per project.
  test.describe(`at ${width} px`, { tag: "@desktop" }, () => {
    test.use({ viewport: { width, height: width < DESKTOP_MIN_WIDTH ? 780 : 900 } });

    test("welcome", async ({ page }) => {
      await page.goto("/");
      await skipIntro(page);
      await expect(page.getByRole("heading", { name: "Your books, read your way" })).toBeVisible();
      await expectPassesQualityChecks(page);
    });

    test("sign-in: email, its error, Check your inbox, and a link that no longer works", async ({
      page,
    }) => {
      await page.goto("/sign-in");
      const email = page.getByRole("textbox", { name: "Email" });
      await expect(email).toBeVisible();
      await expectPassesQualityChecks(page);

      await email.fill("not an address");
      await page.getByRole("button", { name: "Send link" }).click();
      await expect(page.getByRole("alert")).toHaveText(/doesn’t look like an email address/);
      await expectPassesQualityChecks(page);

      await email.fill(newAddress());
      await page.getByRole("button", { name: "Send link" }).click();
      await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
      await expectPassesQualityChecks(page);

      await page.goto("/sign-in/link#token=no-longer-works");
      await expect(page.getByRole("heading", { name: "This link no longer works" })).toBeVisible();
      await expectPassesQualityChecks(page);
    });

    test("a sign-in link while it signs in, and when the API can't be reached", async ({
      page,
    }) => {
      // Hold the first answer, so "Signing you in…" stays; then fail the next.
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let calls = 0;
      await page.route("**/api/v1/auth/verify", async (route) => {
        calls++;
        if (calls === 1) await held;
        await route.fulfill({ status: 503, json: {} });
      });
      await page.goto("/sign-in/link#token=held-then-failed");
      await expect(page.getByRole("heading", { name: "Signing you in…" })).toBeVisible();
      // Nothing to press while it signs in, so no keyboard pass.
      await expectPassesQualityChecks(page, { keyboard: false });

      release();
      await expect(
        page.getByRole("heading", { name: "Margin couldn’t sign you in" }),
      ).toBeVisible();
      await expectPassesQualityChecks(page);
      await page.getByRole("button", { name: "Try again" }).click();
      await expect(
        page.getByRole("heading", { name: "Margin couldn’t sign you in" }),
      ).toBeVisible();
      expect(calls).toBe(2);
    });

    test("Settings, signed out and signed in", async ({ page }) => {
      await page.goto("/settings");
      const account = page.getByRole("region", { name: "Account" });
      await expect(account.getByRole("link", { name: "Sign in" })).toBeVisible();
      await expectPassesQualityChecks(page);

      const address = newAddress();
      await account.getByRole("link", { name: "Sign in" }).click();
      await page.getByRole("textbox", { name: "Email" }).fill(address);
      await page.getByRole("button", { name: "Send link" }).click();
      await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
      await page.goto(await lastLink(page, address));
      await expect(page.getByRole("status").filter({ hasText: "Signed in as" })).toBeVisible();
      await page.goto("/settings");
      await expect(account.getByRole("button", { name: "Sign out" })).toBeVisible();
      await expectPassesQualityChecks(page);
    });

    test("empty library", async ({ page }) => {
      await page.goto("/library");
      await expect(chooseFilesButton(page)).toBeVisible();
      await expectPassesQualityChecks(page);
    });

    test("import queue, with a Book added and a file failed", async ({ page }) => {
      await importBooks(page, [TIME_MACHINE, DRM]);
      await expect(page.getByText("1 of 2 books added")).toBeVisible();
      await expectPassesQualityChecks(page);
    });

    test("library with Books, its Add books panel or sheet and its empty results", async ({
      page,
    }) => {
      await importBooks(page, [TIME_MACHINE, NO_COVER]);
      await page.getByRole("link", { name: "Go to library" }).click();
      await openBook(page, "A Book Without a Cover");
      await page.keyboard.press("ArrowRight");
      await page.getByRole("link", { name: "Library", exact: true }).click();
      await expect(page.getByRole("region", { name: "Continue reading" })).toBeVisible();
      await expectPassesQualityChecks(page);

      const addBooks = page.getByRole("button", { name: "Add books", exact: true });
      await addBooks.click();
      if (width < DESKTOP_MIN_WIDTH) {
        // The phone artboards' Add books sheet.
        await expect(page.getByRole("dialog", { name: "Add books" })).toBeVisible();
        await expectPassesQualityChecks(page);
        await page.keyboard.press("Escape");
      } else {
        await expect(
          page.getByRole("region", { name: "Drop EPUB or PDF files here" }),
        ).toBeVisible();
        await expectPassesQualityChecks(page);
        await addBooks.click();
      }

      await page.getByRole("searchbox", { name: "Search titles and authors" }).fill("zzz");
      await expect(page.getByText("No books match that search.")).toBeVisible();
      await expectPassesQualityChecks(page);

      await page.getByRole("searchbox", { name: "Search titles and authors" }).fill("");
      await page.getByRole("button", { name: /^Favorites/ }).click();
      await expect(page.getByText("No favorites yet.")).toBeVisible();
      await expectPassesQualityChecks(page);
    });

    test("reader, its sheets and its last Screen", async ({ page }) => {
      await importBooks(page, [NO_COVER]);
      await page.getByRole("link", { name: "Go to library" }).click();
      await openBook(page, "A Book Without a Cover");
      await expectPassesQualityChecks(page);

      await page.getByRole("button", { name: "Bookmark this screen" }).click();
      await expect(page.getByRole("button", { name: "Bookmark this screen" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page.getByRole("button", { name: "Contents" }).click();
      await expect(page.getByRole("dialog", { name: "Contents" })).toBeVisible();
      await expectPassesQualityChecks(page);
      await page.getByRole("button", { name: "Close contents" }).click();

      await page.getByRole("button", { name: "Text and theme" }).click();
      await expect(page.getByRole("dialog", { name: "Text and theme" })).toBeVisible();
      await expectPassesQualityChecks(page);
      await page.getByRole("button", { name: "Close text and theme" }).click();

      await page.getByRole("button", { name: "Hide reader controls" }).click();
      await expect(page.getByRole("link", { name: "Library", exact: true })).toBeHidden();
      await expectPassesQualityChecks(page);
      await page.getByRole("button", { name: "Show reader controls" }).click();

      const markFinished = page.getByRole("button", { name: "Mark as finished" });
      for (let turn = 0; turn < 20 && !(await markFinished.isVisible()); turn++) {
        await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(150);
      }
      await expect(markFinished).toBeVisible();
      await expectPassesQualityChecks(page);
    });

    test("reader's selection and Highlight popovers, its note field and its Note", async ({
      page,
    }) => {
      await importBooks(page, [NUMBERED]);
      await page.getByRole("link", { name: "Go to library" }).click();
      await openBook(page, "Numbered Lines");

      await dragOver(page, { line: 2, words: "quick brown fox" });
      await expect(selectionBar(page)).toBeVisible();
      await expectPassesQualityChecks(page);

      await swatch(selectionBar(page), "Green").click();
      await expect(swatch(highlightBar(page), "Green")).toHaveAttribute("aria-pressed", "true");
      await expectPassesQualityChecks(page);

      await highlightBar(page).getByRole("button", { name: "Note" }).click();
      await expect(noteField(page, "quick brown fox")).toBeFocused();
      await expectPassesQualityChecks(page);

      await noteField(page, "quick brown fox").fill("Every letter, once.");
      await page.getByRole("button", { name: "Save" }).click();
      // On phones saving closes the sheet; the marker opens it again.
      if (!isDesktop(page)) await noteMarker(page, "quick brown fox").click();
      await expect(page.getByRole("button", { name: "Edit note" })).toBeVisible();
      await expectPassesQualityChecks(page);
    });

    test("search in book, before typing, with results and with none", async ({ page }) => {
      await importBooks(page, [NUMBERED]);
      await page.getByRole("link", { name: "Go to library" }).click();
      await openBook(page, "Numbered Lines");
      const dialog = page.getByRole("dialog", { name: "Search in book" });
      const field = page.getByRole("combobox", { name: /^Search in / });

      await page.getByRole("button", { name: "Search in book" }).click();
      await expect(dialog).toContainText("Find a word or a name");
      await expectPassesQualityChecks(page);

      await field.fill("line 30");
      await expect(page.getByRole("option")).not.toHaveCount(0);
      await expectPassesQualityChecks(page);

      await field.fill("zebra crossing");
      await expect(dialog).toContainText("Check the spelling, or try a single word.");
      await expectPassesQualityChecks(page);
    });

    test("notes and highlights, empty, with a Note, and filtered to one Book", async ({ page }) => {
      await page.goto("/notes");
      await expect(page.getByText("No highlights yet")).toBeVisible();
      await expectPassesQualityChecks(page);

      await highlightWithNote(page);
      await page.goto("/notes");
      await expect(page.getByRole("article")).toContainText("Every letter, once.");
      await expectPassesQualityChecks(page);

      const chip = page
        .getByRole("group", { name: "Filter by book" })
        .getByRole("button", { name: /^Numbered Lines/ });
      await chip.click();
      await expect(chip).toHaveAttribute("aria-pressed", "true");
      await expectPassesQualityChecks(page);
    });

    test("settings with notes to export", async ({ page }) => {
      await highlightWithNote(page);
      await page.goto("/settings");
      await expect(page.getByRole("button", { name: "Export all as Markdown" })).toBeEnabled();
      await expectPassesQualityChecks(page);
    });

    test("book detail, its Remove confirm, and a Removed Book's Highlights in Notes", async ({
      page,
    }) => {
      await highlightWithNote(page);
      await openDetail(page, "Numbered Lines");
      await expect(page.getByRole("region", { name: "Your highlights" })).toBeVisible();
      await expectPassesQualityChecks(page);

      await page.getByRole("button", { name: "Remove from library" }).click();
      await expect(page.getByRole("group", { name: /^Remove Numbered Lines/ })).toBeVisible();
      await expectPassesQualityChecks(page);

      await page.getByRole("button", { name: "Remove", exact: true }).click();
      await expect(page).toHaveURL("/library");
      await page.goto("/notes");
      await expect(page.getByRole("article")).toContainText("Not on this device");
      await expectPassesQualityChecks(page);
    });

    test("finished", async ({ page }) => {
      await highlightWithNote(page);
      await openDetail(page, "Numbered Lines");
      await page.getByRole("button", { name: "Mark as finished" }).click();
      await expect(page.getByRole("region", { name: "Your featured note" })).toContainText(
        "Every letter, once.",
      );
      await expectPassesQualityChecks(page);
    });

    test("book error", async ({ page }) => {
      await page.goto("/read/no-such-book");
      await expect(
        page.getByRole("heading", { name: "Margin can’t open this book" }),
      ).toBeVisible();
      await expectPassesQualityChecks(page);
    });

    test("settings", async ({ page }) => {
      await page.goto("/settings");
      await expect(page.getByRole("heading", { name: "Reading defaults" })).toBeVisible();
      await expectPassesQualityChecks(page);
    });

    test("library that didn’t load", async ({ page }) => {
      await page.addInitScript(() => {
        navigator.storage.getDirectory = () =>
          Promise.reject(new DOMException("Storage failed (test)", "UnknownError"));
      });
      await page.goto("/library");
      await expect(page.getByRole("heading", { name: "Your library didn’t load" })).toBeVisible();
      await expectPassesQualityChecks(page);
    });

    test("library offline", async ({ page, context }) => {
      await importBooks(page, [TIME_MACHINE]);
      await page.getByRole("link", { name: "Go to library" }).click();
      await context.setOffline(true);
      if (!isDesktop(page)) {
        // A phone shows the offline pop-up once something needs the network.
        await page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: "Settings" })
          .click();
        await page
          .getByRole("region", { name: "Sync" })
          .getByRole("link", { name: "Sign in" })
          .click();
      }
      const offline = page.getByRole("status").filter({ hasText: "offline" });
      await expect(offline).toBeVisible();
      await offline.evaluate((element) =>
        Promise.all(element.getAnimations().map((animation) => animation.finished)),
      );
      await expectPassesQualityChecks(page);
    });
  });
}
