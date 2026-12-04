import type { Page } from "@playwright/test";

/** The Book detail page's main button, whatever the Book status. */
export function mainAction(page: Page) {
  return page.getByRole("link", { name: /^(Start reading|Continue reading|Read again)$/ });
}

/** From a Book's detail page (a grid card opens it), open the reader with the main button. */
export async function readFromDetail(page: Page) {
  await mainAction(page).click();
}
