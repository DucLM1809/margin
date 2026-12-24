import type { Page } from "@playwright/test";

/**
 * Window width from which the web app takes the desktop artboards (the
 * sidebar); narrower, the phone artboards (the tab bar). Mirrors
 * DESKTOP_MIN_WIDTH in @margin/epub, which can't be imported here (it loads
 * foliate-js, a browser-only module).
 */
export const DESKTOP_MIN_WIDTH = 768;

/** Whether the page's window takes the desktop artboards. */
export function isDesktop(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) >= DESKTOP_MIN_WIDTH;
}

/** The main navigation's link to Notes: "Notes & highlights" in the sidebar, "Notes" on the tab bar. */
export function notesLink(page: Page) {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: isDesktop(page) ? "Notes & highlights" : "Notes", exact: true });
}

/** The Notes screen's title: "Notes & highlights" on a desktop window, "Notes" on a phone. */
export function notesHeading(page: Page) {
  return page.getByRole("heading", {
    level: 1,
    name: isDesktop(page) ? "Notes & highlights" : "Notes",
    exact: true,
  });
}

/**
 * The empty library's file picker button: "Choose files" in the desktop drop
 * zone, "Choose EPUB or PDF files" under the phone's Add books (LibraryEmpty).
 */
export function chooseFilesButton(page: Page) {
  return page.getByRole("button", { name: /^Choose (EPUB or PDF )?files/ });
}
