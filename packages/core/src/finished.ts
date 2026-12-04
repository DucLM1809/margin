import type { Book } from "./book";
import type { PlacedHighlight } from "./highlights";

/** How many New Books the Finished screen suggests at most. */
export const SOMETHING_NEW_LIMIT = 3;

/** Everything the Finished screen shows about a Book the reader has just Finished. */
export interface FinishedBook {
  book: Book;
  /** How many Highlights it has. */
  highlightCount: number;
  /** How many of its Highlights have a Note. */
  noteCount: number;
  /**
   * The Featured note (see CONTEXT.md): the Highlight with the longest Note, or
   * the most recent Highlight, without a Note, when the Book has none. Null
   * when the Book has no Highlights.
   */
  featuredNote: PlacedHighlight | null;
  /** Start something new: New Books, the most recently added first, at most SOMETHING_NEW_LIMIT. */
  somethingNew: Book[];
}

/**
 * The Featured note: the longest Note, the most recently updated winning a
 * tie; or the most recent Highlight when none has a Note; or null when there
 * are no Highlights.
 */
export function featuredNote(highlights: readonly PlacedHighlight[]): PlacedHighlight | null {
  let longest: { highlight: PlacedHighlight; length: number } | null = null;
  for (const highlight of highlights) {
    if (highlight.note === null) continue;
    const length = highlight.note.length;
    if (
      longest === null ||
      length > longest.length ||
      (length === longest.length && highlight.updatedAt > longest.highlight.updatedAt)
    ) {
      longest = { highlight, length };
    }
  }
  if (longest) return longest.highlight;
  return highlights.reduce<PlacedHighlight | null>(
    (latest, highlight) => (latest && latest.createdAt > highlight.createdAt ? latest : highlight),
    null,
  );
}

/** Start something new: the New Books, the most recently added first, at most SOMETHING_NEW_LIMIT. */
export function somethingNew(books: readonly Book[]): Book[] {
  return books
    .filter((book) => book.status === "NEW")
    .sort((a, b) => b.addedAt - a.addedAt)
    .slice(0, SOMETHING_NEW_LIMIT);
}
