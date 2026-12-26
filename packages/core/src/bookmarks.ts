import { compareCfi } from "@margin/epub";
import { startOf, type BookLocation, type TextRange } from "./locations";

/**
 * A saved Reading position the user marked deliberately (see CONTEXT.md), at
 * the first character of the Screen that was bookmarked (in a PDF, the start
 * of the first Page on it).
 */
export type Bookmark = BookmarkFacts & BookLocation;

interface BookmarkFacts {
  id: string;
  bookId: string;
  /** The Page the Bookmark is on (ADR-0002), the same at every text size. */
  page: number;
  /** The start of the bookmarked Screen's text, to recognise it by. */
  snippet: string;
  /** Milliseconds since the epoch. */
  createdAt: number;
}

/** What of its Book a Screen or Spread shows. */
export type ScreenRange =
  /** The CFIs of its first character, and of just past its last. */
  | { kind: "epub"; start: string; end: string }
  /** Its first and last Pages. */
  | { kind: "pdf"; first: number; last: number };

/** Longest snippet kept, in characters, before the ellipsis. */
const SNIPPET_LENGTH = 140;

/**
 * A snippet of a Screen's text: whitespace and control characters (a PDF's text
 * may hold them) collapsed, cut on a whole word with an ellipsis.
 */
export function snippetOf(text: string): string {
  const collapsed = text.replace(/[\p{Cc}\s]+/gu, " ").trim();
  if (collapsed.length <= SNIPPET_LENGTH) return collapsed;
  const cut = collapsed.slice(0, SNIPPET_LENGTH);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/**
 * Whether a place in a Book is on a Screen: in an EPUB, from its first
 * character up to, not at, its end; in a PDF, anywhere on its Pages.
 */
export function isOnScreen({ at, screen }: { at: BookLocation; screen: ScreenRange }): boolean {
  if (at.kind === "pdf") {
    return screen.kind === "pdf" && screen.first <= at.page && at.page <= screen.last;
  }
  return (
    screen.kind === "epub" &&
    compareCfi({ a: screen.start, b: at.cfi }) <= 0 &&
    compareCfi({ a: at.cfi, b: screen.end }) < 0
  );
}

/**
 * Places in a Book (Bookmarks, Highlights) in the order they come in its text;
 * the older first where two start together.
 */
export function inBookOrder<T extends (BookLocation | TextRange) & { createdAt: number }>(
  places: readonly T[],
): T[] {
  return [...places].sort(
    (a, b) => compareLocations({ a: startOf(a), b: startOf(b) }) || a.createdAt - b.createdAt,
  );
}

function compareLocations({ a, b }: { a: BookLocation; b: BookLocation }): number {
  if (a.kind === "epub" && b.kind === "epub") return compareCfi({ a: a.cfi, b: b.cfi });
  if (a.kind === "pdf" && b.kind === "pdf") return a.page - b.page || a.offset - b.offset;
  // One Book's are all of its kind; this only keeps the order total.
  return a.kind === "epub" ? -1 : 1;
}
