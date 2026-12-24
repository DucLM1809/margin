import { expect, type Page } from "@playwright/test";
import { isDesktop } from "./app-layout";

export const contents = (page: Page) => page.getByRole("dialog", { name: "Contents" });
export const chapters = (page: Page) =>
  contents(page).getByRole("region", { name: "Chapters" }).getByRole("listitem");
export const bookmarkList = (page: Page) =>
  contents(page).getByRole("region", { name: "Bookmarks" });
export const bookmarkToggle = (page: Page) =>
  page.getByRole("button", { name: "Bookmark this screen" });

export async function openContents(page: Page) {
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await expect(contents(page)).toBeVisible();
}

/** Open the contents at their Bookmarks: on phones (ReaderToc) a tab of their own. */
export async function openBookmarks(page: Page) {
  await openContents(page);
  if (isDesktop(page)) return;
  await contents(page)
    .getByRole("group", { name: "Show" })
    .getByRole("button", { name: "Bookmarks" })
    .click();
}
