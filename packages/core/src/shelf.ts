import type { Book } from "./book";

/** The library's filter chips, in the order they are shown. */
export const SHELF_FILTERS = ["all", "reading", "new", "finished", "favorites"] as const;

/** Which Books the library grid shows: all of them, one Book status, or the favorites. */
export type ShelfFilter = (typeof SHELF_FILTERS)[number];

/** How many Books each filter holds; `all` and `reading` also make the library header. */
export type ShelfCounts = Readonly<Record<ShelfFilter, number>>;

/** Count the Books under each filter. */
export function shelfCounts(books: readonly Book[]): ShelfCounts {
  return {
    all: books.length,
    reading: books.filter((book) => isIn({ book, filter: "reading" })).length,
    new: books.filter((book) => isIn({ book, filter: "new" })).length,
    finished: books.filter((book) => isIn({ book, filter: "finished" })).length,
    favorites: books.filter((book) => isIn({ book, filter: "favorites" })).length,
  };
}

/**
 * The Books under a filter whose title or author holds the search, ignoring
 * case and the spaces around it, in the order given. An empty search matches every Book.
 */
export function browseShelf({
  books,
  filter,
  search,
}: {
  books: readonly Book[];
  filter: ShelfFilter;
  search: string;
}): Book[] {
  const needle = search.trim().toLowerCase();
  return books.filter((book) => isIn({ book, filter }) && matches({ book, needle }));
}

/** How many Books the continue-reading band holds at most. */
export const CONTINUE_LIMIT = 3;

/**
 * The Books for the continue-reading band: of the recent Books (the last
 * opened first), the first few that aren't Finished, in that order.
 */
export function continueReading(recent: readonly Book[]): Book[] {
  return recent.filter((book) => book.status !== "FINISHED").slice(0, CONTINUE_LIMIT);
}

function isIn({ book, filter }: { book: Book; filter: ShelfFilter }): boolean {
  switch (filter) {
    case "all":
      return true;
    case "reading":
      return book.status === "READING";
    case "new":
      return book.status === "NEW";
    case "finished":
      return book.status === "FINISHED";
    case "favorites":
      return book.favorite;
    default: {
      const _exhaustive: never = filter;
      return _exhaustive;
    }
  }
}

function matches({ book, needle }: { book: Book; needle: string }): boolean {
  if (needle === "") return true;
  return [book.title, book.author ?? ""].some((field) => field.toLowerCase().includes(needle));
}
