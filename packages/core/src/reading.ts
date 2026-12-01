import { pageContaining } from "@margin/epub";
import type { Book, Chapter } from "./book";

/** Where a Screen sits in its Book, from the CFI of its first character. */
export interface ScreenPlace {
  /** The Page of the Screen's first character (ADR-0002). */
  page: number;
  pageCount: number;
  /** The chapter the Page is in, or null before the first chapter starts. */
  chapter: { title: string; page: number; pageCount: number } | null;
  /** How far through the Book the Page is: 0 on Page 1, 1 on the last Page. */
  fraction: number;
}

/** What the reader needs to show a Book. */
export interface ReadingBook {
  book: Book;
  /** The EPUB file. */
  file: Blob;
  chapters: Chapter[];
  /** Where the Screen starting at this CFI is in the Book. */
  locate(cfi: string): ScreenPlace;
}

/** Why a Book can't be opened. */
export type OpenFailure =
  /** No Book with that id in the library. */
  | "not-found"
  /** The Book's file is no longer on this Device. */
  | "missing-file";

export type OpenOutcome =
  { status: "opened"; reading: ReadingBook } | { status: "failed"; reason: OpenFailure };

export function readingBook({
  book,
  file,
  chapters,
  positions,
}: {
  book: Book;
  file: Blob;
  chapters: Chapter[];
  positions: readonly string[];
}): ReadingBook {
  const pageCount = Math.max(1, positions.length);
  return {
    book,
    file,
    chapters,
    locate(cfi) {
      const page = pageContaining({ positions, cfi });
      return {
        page,
        pageCount,
        chapter: chapterAround({ chapters, page, pageCount }),
        fraction: pageCount > 1 ? (page - 1) / (pageCount - 1) : 0,
      };
    },
  };
}

/**
 * The chapter a Page is in: the one starting latest at or before it (the last
 * listed, when several start on that Page). It runs until the next chapter's
 * start Page, or to the end of the Book.
 */
function chapterAround({
  chapters,
  page,
  pageCount,
}: {
  chapters: readonly Chapter[];
  page: number;
  pageCount: number;
}): ScreenPlace["chapter"] {
  let current: Chapter | null = null;
  let nextStart = pageCount + 1;
  for (const chapter of chapters) {
    if (chapter.page <= page) {
      if (!current || chapter.page >= current.page) current = chapter;
    } else {
      nextStart = Math.min(nextStart, chapter.page);
    }
  }
  if (!current) return null;
  return {
    title: current.title,
    page: page - current.page + 1,
    pageCount: nextStart - current.page,
  };
}
