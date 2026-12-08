import type { Page } from "@playwright/test";
import { isDesktop } from "./app-layout";

/** The Book detail page's main button, whatever the Book status. */
export function mainAction(page: Page) {
  return page.getByRole("link", { name: /^(Start reading|Continue reading|Read again)$/ });
}

/**
 * The favorite toggle on Book detail and Finished: the heart on the cover,
 * named after the Book, on a desktop window; the pill saying so on a phone.
 */
export function favoriteToggle(
  page: Page,
  { title, favorite }: { title: string; favorite: boolean },
) {
  if (isDesktop(page)) {
    const name = favorite ? `Remove ${title} from favorites` : `Add ${title} to favorites`;
    return page.getByRole("button", { name });
  }
  const name = favorite ? "In your favorites" : "Add to favorites";
  return page.getByRole("button", { name });
}

/** From a Book's detail page (a grid card opens it), open the reader with the main button. */
export async function readFromDetail(page: Page) {
  await mainAction(page).click();
}
