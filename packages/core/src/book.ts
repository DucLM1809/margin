import type { Chapter } from "@margin/epub";
import type { DeviceKind } from "./api/auth";

export type { Chapter } from "@margin/epub";

/** One entry in a Book's contents, whatever its kind: what a list of chapters shows. */
export type ContentsEntry = Pick<Chapter, "title" | "depth" | "page">;

/** Where the reader is with a Book (see CONTEXT.md). */
export type BookStatus = "NEW" | "READING" | "FINISHED";

/** Cover colours from the design tokens (--cv-*). */
export type CoverColour = "orange" | "ink" | "forest" | "sage" | "blush" | "butter" | "cream";

/** A Book's own cover image, or a Generated cover's colours. */
export type BookCover =
  { kind: "image" } | { kind: "generated"; background: CoverColour; foreground: CoverColour };

/** How far through a Book its Reading position is, for showing progress without opening it. */
export interface ReadingProgress {
  /** Number of the chapter in the Book's contents (from 1), or null before the first chapter. */
  chapter: number | null;
  /** The Page of the Reading position (ADR-0002). */
  page: number;
  /** 0 on Page 1, 1 on the last Page. */
  fraction: number;
}

/** When and on which Device a Book's Reading position was recorded. */
export interface LastRead {
  /** Milliseconds since the epoch. */
  at: number;
  on: ReadOn;
}

/** Which Device a Book was last read on. */
export type ReadOn =
  | { kind: "this-device" }
  /**
   * Another Device on the Account, by its kind; null for a position that
   * synced before Devices' kinds did.
   */
  | { kind: "other-device"; deviceKind: DeviceKind | null };

/**
 * A Book in the user's library (see CONTEXT.md): an EPUB this version reads, a
 * PDF it imports, or one of a kind it can't open.
 */
export type Book = EpubBook | PdfBook | UnsupportedBook;

export type EpubBook = BookFacts & { kind: "epub" };

export type PdfBook = BookFacts & { kind: "pdf" };

/**
 * A Book of a kind this version of Margin can't open (a later
 * version's), known from Sync: listed, but never handed to the reader.
 */
export type UnsupportedBook = BookFacts & { kind: "unsupported" };

interface BookFacts {
  id: string;
  /** SHA-256 of the Book's file, lowercase hex: its identity across Devices. */
  contentHash: string;
  title: string;
  author: string | null;
  language: string | null;
  chapterCount: number;
  /** Pages of 1,024 characters in an EPUB, the file's own in a PDF (ADR-0002). */
  pageCount: number;
  cover: BookCover;
  status: BookStatus;
  /** When the Book was marked Finished (ms since the epoch); null unless its status is FINISHED. */
  finishedAt: number | null;
  favorite: boolean;
  /** Milliseconds since the epoch. */
  addedAt: number;
  /** Where the Reading position is, or null before the Book is first read. */
  progress: ReadingProgress | null;
  /** When and where the Reading position was recorded, or null before the Book is first read. */
  lastRead: LastRead | null;
}

/** Background and title colours for Generated covers, all with readable contrast. */
const GENERATED_COVERS: readonly [[CoverColour, CoverColour], ...[CoverColour, CoverColour][]] = [
  ["forest", "cream"],
  ["orange", "ink"],
  ["ink", "butter"],
  ["sage", "ink"],
  ["blush", "ink"],
  ["butter", "forest"],
];

/** A Generated cover's colours, picked from the content hash so they never change. */
export function generatedCover(contentHash: string): BookCover {
  const pick = Number.parseInt(contentHash.slice(0, 8), 16) % GENERATED_COVERS.length;
  const [background, foreground] = GENERATED_COVERS[pick] ?? GENERATED_COVERS[0];
  return { kind: "generated", background, foreground };
}
