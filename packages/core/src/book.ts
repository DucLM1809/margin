export type { Chapter } from "@margin/epub";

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

/** A Book in the user's library (see CONTEXT.md). */
export interface Book {
  id: string;
  /** SHA-256 of the EPUB file, lowercase hex: the Book's identity across Devices. */
  contentHash: string;
  title: string;
  author: string | null;
  language: string | null;
  chapterCount: number;
  /** Pages of 1,024 characters (ADR-0002). */
  pageCount: number;
  cover: BookCover;
  status: BookStatus;
  favorite: boolean;
  /** Milliseconds since the epoch. */
  addedAt: number;
  /** Where the Reading position is, or null before the Book is first read. */
  progress: ReadingProgress | null;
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
