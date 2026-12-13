import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeIssues } from "./axe";
import { readFromDetail } from "./book-detail-page";
import { signIn } from "./devices";
import { importBooks, NUMBERED, TIME_MACHINE } from "./library";
import {
  breakBookReads,
  deleteBookFiles,
  heal,
  holdBookReads,
  lockReadingPositions,
  release,
  startReading,
} from "./library-storage";
import { newAddress } from "./mail-sink";

const books = (page: Page) => page.getByRole("list", { name: "Books" });
const tabBar = (page: Page) => page.getByRole("navigation", { name: "Main" });
const loadError = (page: Page) =>
  page.getByRole("heading", { level: 2, name: "Your library didn’t load" });
const tryAgain = (page: Page) => page.getByRole("button", { name: "Try again" });
const offlinePopUp = (page: Page) => page.getByRole("status").filter({ hasText: "You’re offline" });
const removeFromLibrary = (page: Page) => page.getByRole("button", { name: "Remove from library" });

async function bottom(page: Page, name: string): Promise<number> {
  const box = await page.getByRole("button", { name }).boundingBox();
  if (!box) throw new Error(`${name} is not laid out`);
  return box.y + box.height;
}

test("loading: the Library title over skeletons of the card, four chips and the grid", async ({
  page,
}) => {
  await startReading(page);
  const hold = await holdBookReads(page);
  await page.reload();

  await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
  await expect(page.getByTestId("chips-skeleton").locator("[data-skeleton]")).toHaveCount(4);
  await expect(page.getByTestId("grid-skeleton")).toBeVisible();
  await expect(tabBar(page)).toBeVisible();
  await expectNoSeriousAxeIssues(page);

  await hold.release();
  await expect(books(page).getByRole("listitem")).toHaveCount(1);
});

test.describe("the library didn’t load", () => {
  test("says so under the Library title, with Try again at the foot and Open Settings", async ({
    page,
  }) => {
    await startReading(page);
    await breakBookReads(page);
    await page.reload();

    await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
    const alert = page.getByRole("alert");
    await expect(alert.getByRole("heading", { level: 2 })).toHaveText("Your library didn’t load");
    await expect(alert).toContainText("couldn’t read its saved books on this phone");
    await expect(alert).toContainText("restart the app");
    await expect(page.getByRole("link", { name: "Open Settings" })).toBeVisible();
    const tabBarTop = (await tabBar(page).boundingBox())?.y ?? 0;
    expect(tabBarTop - (await bottom(page, "Try again"))).toBeLessThan(120);
    await expectNoSeriousAxeIssues(page);
  });

  test("Try again shows Trying again while it runs, then the Books", async ({ page }) => {
    await startReading(page);
    await breakBookReads(page);
    await page.reload();
    await expect(loadError(page)).toBeVisible();

    await page.evaluate(lockReadingPositions);
    await heal(page);
    await tryAgain(page).click();

    await expect(page.getByRole("heading", { level: 2, name: "Trying again" })).toBeVisible();
    await expect(page.getByRole("progressbar", { name: "Trying again" })).toBeVisible();
    await expect(loadError(page)).toHaveCount(0);
    await expectNoSeriousAxeIssues(page);

    await release(page);
    await expect(books(page).getByRole("listitem")).toHaveCount(1);
  });
});

test.describe("a Book that can’t be opened", () => {
  test("names the Book over its cover, with Back to library and Remove, which works", async ({
    page,
  }) => {
    await startReading(page);
    await deleteBookFiles(page);
    await books(page).getByRole("listitem").first().getByRole("link").click();
    await readFromDetail(page);

    const alert = page.getByRole("alert");
    await expect(
      alert.getByRole("heading", { level: 1, name: "The Time Machine can’t be opened" }),
    ).toBeVisible();
    await expect(page.getByTestId("book-cover")).toBeVisible();
    // The back chevron, and the ink button at the foot; no desktop top bar.
    await expect(page.getByRole("link", { name: "Back to library" })).toHaveCount(2);
    await expect(page.getByRole("banner")).toHaveCount(0);
    await expect(tabBar(page)).toHaveCount(0);
    await expectNoSeriousAxeIssues(page);

    await removeFromLibrary(page).click();

    await expect(page.getByRole("status").filter({ hasText: "removed" })).toContainText(
      "The Time Machine removed from your library",
    );
    await expect(removeFromLibrary(page)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Back to library" }).last()).toBeFocused();

    await page.getByRole("link", { name: "Back to library" }).first().click();
    await expect(page).toHaveURL("/library");
    await expect(page.getByRole("link", { name: /The Time Machine/ })).toHaveCount(0);
  });

  test("an unknown Book says so without Remove", async ({ page }) => {
    await page.goto("/read/no-such-book");

    await expect(
      page.getByRole("heading", { level: 1, name: "Margin can’t open this book" }),
    ).toBeVisible();
    await expect(removeFromLibrary(page)).toHaveCount(0);
    await expectNoSeriousAxeIssues(page);
  });
});

test.describe("offline", () => {
  test("reading and the library show no pop-up; Sign in does, and Retry keeps it until online", async ({
    page,
    context,
  }) => {
    await importBooks(page, TIME_MACHINE);
    await context.setOffline(true);

    await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
    await expect(offlinePopUp(page)).toHaveCount(0);
    await books(page).getByRole("listitem").first().getByRole("link").click();
    await readFromDetail(page);
    await expect(page.getByRole("contentinfo")).toContainText("Page ");
    await expect(offlinePopUp(page)).toHaveCount(0);

    // In the app, as a page load can't reach the server offline.
    await page.goBack();
    await page.goBack();
    await tabBar(page).getByRole("link", { name: "Settings" }).click();
    await page.getByRole("region", { name: "Sync" }).getByRole("link", { name: "Sign in" }).click();

    await expect(page).toHaveURL("/settings");
    await expect(offlinePopUp(page)).toContainText(
      "Your books, highlights and notes still work. They sync when you’re back online.",
    );
    // Let it finish rising in, so axe measures its settled colours.
    await offlinePopUp(page).evaluate((element) =>
      Promise.all(element.getAnimations().map((animation) => animation.finished)),
    );
    await expectNoSeriousAxeIssues(page);
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(offlinePopUp(page)).toBeVisible();

    await context.setOffline(false);
    await expect(offlinePopUp(page)).toHaveCount(0);
    await page.getByRole("region", { name: "Sync" }).getByRole("link", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/sign-in");
  });

  test("Sync now offline shows the pop-up instead of syncing", async ({ page, context }) => {
    await signIn(page, newAddress());
    await importBooks(page, NUMBERED);
    await page.goto("/settings");
    await context.setOffline(true);
    await expect(offlinePopUp(page)).toHaveCount(0);

    await page.getByRole("button", { name: "Sync now" }).click();

    await expect(offlinePopUp(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Sync now" })).toBeEnabled();
  });

  test("coming back online while reading clears it, so the next offline spell starts quiet", async ({
    page,
    context,
  }) => {
    await importBooks(page, TIME_MACHINE);
    await tabBar(page).getByRole("link", { name: "Settings" }).click();
    await context.setOffline(true);
    await page.getByRole("region", { name: "Sync" }).getByRole("link", { name: "Sign in" }).click();
    await expect(offlinePopUp(page)).toBeVisible();

    // The reader has no tab bar or pop-up.
    await tabBar(page).getByRole("link", { name: "Library" }).click();
    await books(page).getByRole("listitem").first().getByRole("link").click();
    await readFromDetail(page);
    await expect(page.getByRole("contentinfo")).toContainText("Page ");
    await context.setOffline(false);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
    await context.setOffline(true);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
    await page.goBack();
    await page.goBack();

    await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
    await expect(offlinePopUp(page)).toHaveCount(0);
  });
});
