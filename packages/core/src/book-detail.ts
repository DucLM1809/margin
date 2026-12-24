import type { Book, ContentsEntry } from "./book";
import type { PlacedHighlight } from "./highlights";

/** How many of its latest Highlights the Book detail page shows. */
export const LATEST_HIGHLIGHTS = 3;

/** Everything the Book detail page shows about one Book in the library. */
export interface BookDetail {
  /** Its facts, Book status and progress. */
  book: Book;
  /** Its table of contents, each chapter with its start Page. */
  chapters: ContentsEntry[];
  /** How many Highlights it has. */
  highlightCount: number;
  /** Its latest Highlights, with their Notes: the newest first, at most LATEST_HIGHLIGHTS. */
  latestHighlights: PlacedHighlight[];
}

/** The newest Highlights first, at most LATEST_HIGHLIGHTS of them. */
export function latestHighlights(highlights: readonly PlacedHighlight[]): PlacedHighlight[] {
  return [...highlights].sort((a, b) => b.createdAt - a.createdAt).slice(0, LATEST_HIGHLIGHTS);
}
