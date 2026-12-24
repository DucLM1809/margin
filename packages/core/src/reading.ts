import {
  pageContaining,
  readSearchableText,
  type ScreenChange,
  type SearchableText,
  type TextHit,
  type TextHits,
} from "@margin/epub";

export type { ScreenChange };
import type { Book, Chapter, EpubBook, PdfBook, ReadingProgress, UnsupportedBook } from "./book";
import type { HighlightPlace } from "./highlights";
import type { PdfChapter } from "@margin/pdf";
import type { BookLocation, InEpub, InPdf, TextRange } from "./locations";

/**
 * One place Search in book found the query, a Search match: its text with
 * context, chapter and Page, and where the match is in the Book.
 */
export type SearchHit = Omit<TextHit, "cfi"> &
  TextRange & {
    /** The Page the match starts on (ADR-0002). */
    page: number;
    /** Title of the chapter the match is in, or null before the first chapter starts. */
    chapter: string | null;
  };

/**
 * What Search in book found in an EPUB: at most SEARCH_LIMIT hits in reading
 * order, and whether there were more ("showing first 200").
 */
export type SearchResults = Omit<TextHits, "hits"> & { hits: InEpub<SearchHit>[] };

/** Where a Screen sits in its Book, from its first character. */
export interface ScreenPlace {
  /** The Page of the Screen's first character (ADR-0002). */
  page: number;
  pageCount: number;
  /**
   * The chapter the Page is in, or null before the first chapter starts: its
   * number in the contents (from 1), title, and the Page's place in it.
   */
  chapter: { number: number; title: string; page: number; pageCount: number } | null;
  /** How far through the Book the Page is: 0 on Page 1, 1 on the last Page. */
  fraction: number;
}

/** What the reader needs to show a Book, by its kind. */
export type ReadingBook = EpubReading | PdfReading;

interface ReadingFacts {
  /** The Book's file. */
  file: Blob;
  /** The chapter and Page the Book opens at, to show while its pages are laid out. */
  opening: ReadingProgress;
  /** How many Pages the Book has (ADR-0002); at least 1. */
  pageCount: number;
}

export interface PdfReading extends ReadingFacts {
  kind: "pdf";
  book: PdfBook;
  chapters: PdfChapter[];
  /** The Reading position to open at, or null to open at the Book's start. */
  position: InPdf<BookLocation> | null;
  /** Where the Screen starting with this Page is in the Book. */
  locate(page: number): ScreenPlace;
}

export interface EpubReading extends ReadingFacts {
  kind: "epub";
  book: EpubBook;
  chapters: Chapter[];
  /** CFI of the Reading position to open at, or null to open at the Book's start. */
  position: string | null;
  /** Where the Screen starting at this CFI is in the Book. */
  locate(cfi: string): ScreenPlace;
  /**
   * CFI of a Page's first character, to jump to it; a Page before the first or
   * after the last is taken as that one. Null for a Book with no counted text.
   */
  pageStart(page: number): string | null;
  /**
   * Search in book: where the Book's text holds the query, ignoring case,
   * accents and runs of whitespace, within one paragraph at a time. Finds
   * nothing for a query too short to search (`isSearchable`). The first search
   * reads the Book's text; later ones reuse it.
   */
  search(query: string): Promise<SearchResults>;
}

/** Why a Book can't be opened, with the Book when the library knows it. */
export type OpenFailure =
  /** No Book with that id in the library. */
  | { status: "failed"; reason: "not-found" }
  /** The Book's file is no longer on this Device. */
  | { status: "failed"; reason: "missing-file"; book: Book }
  /** The Book is of a kind this version of Margin can't open: it needs updating. */
  | { status: "failed"; reason: "unsupported"; book: UnsupportedBook };

export type OpenOutcome = { status: "opened"; reading: ReadingBook } | OpenFailure;

/**
 * Where to open a Book: at its Reading position, at its first Screen (Read
 * again), or at the start of a chapter (by its number in the contents, from 1).
 * Opening anywhere but the Reading position is a jump, so it never changes Book
 * status; only a Page turn does.
 */
export type OpenAt =
  { kind: "reading-position" } | { kind: "start" } | { kind: "chapter"; chapter: number };

export function epubReading({
  book,
  file,
  chapters,
  positions,
  position,
}: {
  book: EpubBook;
  file: Blob;
  chapters: Chapter[];
  positions: readonly string[];
  position: string | null;
}): EpubReading {
  let text: Promise<SearchableText> | null = null;
  const locate = (cfi: string) => placeOf({ chapters, positions, cfi });
  const placed = (hit: TextHit): InEpub<SearchHit> => {
    const { page, chapter } = locate(hit.cfi);
    return { ...hit, kind: "epub", page, chapter: chapter?.title ?? null };
  };
  return {
    kind: "epub",
    book,
    file,
    chapters,
    position,
    // With no position and no counted text, any CFI is on Page 1.
    opening: progressAt(placeOf({ chapters, positions, cfi: position ?? positions[0] ?? "" })),
    pageCount: Math.max(1, positions.length),
    locate,
    pageStart: (page) => positions[Math.min(Math.max(page, 1), positions.length) - 1] ?? null,
    async search(query) {
      // A failed read is tried again by the next search.
      text ??= readSearchableText(file).catch((error: unknown) => {
        text = null;
        throw error;
      });
      const { hits, capped } = (await text).find(query);
      return { hits: hits.map(placed), capped };
    },
  };
}

export function pdfReading({
  book,
  file,
  chapters,
  position,
}: Pick<PdfReading, "book" | "file" | "chapters" | "position">): PdfReading {
  const { pageCount } = book;
  const locate = (page: number) => placeOnPage({ chapters, pageCount, page });
  return {
    kind: "pdf",
    book,
    file,
    chapters,
    position,
    opening: progressAt(locate(position?.page ?? 1)),
    pageCount,
    locate,
  };
}

/** The part of a Screen's place kept as the Book's progress. */
export function progressAt({ chapter, page, fraction }: ScreenPlace): ReadingProgress {
  return { chapter: chapter?.number ?? null, page, fraction };
}

/** Where a Highlight's text, starting at a CFI, is in a Book (see HighlightPlace). */
export function highlightPlace(book: {
  chapters: readonly Chapter[];
  positions: readonly string[];
  cfi: string;
}): HighlightPlace {
  const { page, chapter } = placeOf(book);
  return { page, chapter: chapter?.number ?? null };
}

/** Where the Screen starting at a CFI is in a Book, from the Book's chapters and Page starts. */
export function placeOf({
  chapters,
  positions,
  cfi,
}: {
  chapters: readonly Chapter[];
  positions: readonly string[];
  cfi: string;
}): ScreenPlace {
  return placeOnPage({
    chapters,
    page: pageContaining({ positions, cfi }),
    pageCount: Math.max(1, positions.length),
  });
}

/** Where a Screen starting on a Page is in a Book. */
export function placeOnPage({
  chapters,
  page,
  pageCount,
}: {
  chapters: readonly ChapterStart[];
  page: number;
  pageCount: number;
}): ScreenPlace {
  return {
    page,
    pageCount,
    chapter: chapterAround({ chapters, page, pageCount }),
    fraction: pageCount > 1 ? (page - 1) / (pageCount - 1) : 0,
  };
}

/** What places a chapter in its Book, whatever the Book's kind. */
type ChapterStart = Pick<Chapter, "title" | "page">;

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
  chapters: readonly ChapterStart[];
  page: number;
  pageCount: number;
}): ScreenPlace["chapter"] {
  let current: { chapter: ChapterStart; number: number } | null = null;
  let nextStart = pageCount + 1;
  for (const [index, chapter] of chapters.entries()) {
    if (chapter.page <= page) {
      if (!current || chapter.page >= current.chapter.page)
        current = { chapter, number: index + 1 };
    } else {
      nextStart = Math.min(nextStart, chapter.page);
    }
  }
  if (!current) return null;
  const { chapter, number } = current;
  return {
    number,
    title: chapter.title,
    page: page - chapter.page + 1,
    pageCount: nextStart - chapter.page,
  };
}
