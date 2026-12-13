import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeIssues } from "./axe";
import { holdSplash } from "./first-launch";

const STEPS = [
  {
    title: "Read EPUBs your way",
    body: /Three themes, three typefaces and seven text sizes/,
    art: "/art/welcome-reader.svg",
  },
  {
    title: "Highlight, then write in the margin",
    body: /Pick a colour, add a note/,
    art: "/art/intro-journal.svg",
  },
  {
    title: "Pick up on any device",
    body: /Reading positions and highlights stay in step across your phone, tablet and computer/,
    art: "/art/intro-lamp.svg",
  },
] as const;

const stepHeading = (page: Page, title: string) =>
  page.getByRole("heading", { level: 1, name: title, exact: true });
const welcomeHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Your books, read your way." });
const nextButton = (page: Page) => page.getByRole("button", { name: "Next" });
const skipLink = (page: Page) => page.getByRole("link", { name: "Skip" });
const getStarted = (page: Page) => page.getByRole("link", { name: "Get started" });

/** The window scrolls sideways by this much; 0 when everything fits. */
const sidewaysOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("the splash shows the wordmark and tagline while the library opens", async ({ page }) => {
  await holdSplash(page);
  await page.goto("/");

  await expect(page.getByRole("status")).toHaveText("Opening your library");
  await expect(page.getByText("Margin", { exact: true })).toBeVisible();
  await expect(page.getByText("with room in the margin")).toBeVisible();
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  await expectNoSeriousAxeIssues(page);
});

test("a first launch walks the 3-step intro, then Get started opens the Welcome", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL("/intro");

  for (const [i, step] of STEPS.entries()) {
    const last = i === STEPS.length - 1;
    await expect(stepHeading(page, step.title)).toBeVisible();
    await expect(page.getByRole("img", { name: `Step ${i + 1} of 3` })).toBeVisible();
    await expect(page.getByText(step.body)).toBeVisible();
    await expect(page.locator("img")).toHaveAttribute("src", step.art);
    await expect(page.locator("img")).toHaveAttribute("alt", "");
    // The action sits under the words, edge to edge of the text column.
    const action = last ? getStarted(page) : nextButton(page);
    const heading = await stepHeading(page, step.title).boundingBox();
    const actionBox = await action.boundingBox();
    if (!heading || !actionBox) throw new Error("Intro not laid out");
    expect(actionBox.y).toBeGreaterThan(heading.y);
    expect(actionBox.width).toBeCloseTo(heading.width, 0);
    expect(actionBox.height).toBe(56);
    await expect(skipLink(page)).toHaveCount(last ? 0 : 1);
    expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
    await expectNoSeriousAxeIssues(page);

    if (!last) {
      await nextButton(page).click();
      // The new step is announced: focus moves to its heading.
      await expect(stepHeading(page, STEPS[i + 1]?.title ?? "")).toBeFocused();
    }
  }
  // The Sync step promises places and highlights, never the files (ADR-0001).
  await expect(page.getByText(/\bbooks?\b|files?/i)).toHaveCount(0);

  await getStarted(page).click();
  await expect(page).toHaveURL("/welcome");
  await expect(welcomeHeading(page)).toBeVisible();
});

test("Skip opens the Welcome, and the intro doesn’t come back after a reload", async ({ page }) => {
  await page.goto("/");
  await expect(stepHeading(page, STEPS[0].title)).toBeVisible();

  await skipLink(page).click();
  await expect(page).toHaveURL("/welcome");
  await expect(welcomeHeading(page)).toBeVisible();

  await page.reload();
  await expect(welcomeHeading(page)).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL("/library");
  await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
});

test("Skip from a later step opens the Welcome too", async ({ page }) => {
  await page.goto("/");
  await nextButton(page).click();
  await expect(stepHeading(page, STEPS[1].title)).toBeVisible();

  await skipLink(page).click();

  await expect(page).toHaveURL("/welcome");
  await expect(welcomeHeading(page)).toBeVisible();
});

test("the phone Welcome: covers over the words, Add your first book at the bottom", async ({
  page,
  viewport,
}) => {
  await page.goto("/");
  await skipLink(page).click();
  await expect(welcomeHeading(page)).toBeVisible();

  // The fan of covers is decoration; the screen has no picture to describe.
  await expect(page.getByText("Pride and Prejudice")).toBeVisible();
  await expect(page.getByRole("img")).toHaveCount(0);
  await expect(page.getByText("with room in the margin")).toBeVisible();
  await expect(page.getByText(/DRM-free EPUBs\. They stay on this device/)).toBeVisible();

  const cover = await page.getByText("Pride and Prejudice").boundingBox();
  const heading = await welcomeHeading(page).boundingBox();
  const add = await page.getByRole("link", { name: "Add your first book" }).boundingBox();
  const have = await page.getByRole("link", { name: "I already have a library" }).boundingBox();
  if (!cover || !heading || !add || !have || !viewport) throw new Error("Welcome not laid out");
  expect(cover.y + cover.height).toBeLessThanOrEqual(heading.y);
  expect(add.width).toBeCloseTo(heading.width, 0);
  expect(have.y).toBeGreaterThan(add.y + add.height);
  expect(have.y + have.height).toBeLessThanOrEqual(viewport.height);
  expect(have.height).toBeGreaterThanOrEqual(44);
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  await expectNoSeriousAxeIssues(page);
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("nothing in the intro moves", async ({ page }) => {
    await page.goto("/");
    await expect(stepHeading(page, STEPS[0].title)).toBeVisible();
    expect(await nextButton(page).evaluate((b) => getComputedStyle(b).transitionProperty)).toBe(
      "none",
    );

    await nextButton(page).click();
    await expect(stepHeading(page, STEPS[1].title)).toBeVisible();
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  });
});
