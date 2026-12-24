import type { RangeCfi } from "@margin/epub";
import type { SyncedLocation, SyncedRange } from "./api/sync";

/**
 * Where a Reading position or Bookmark is in its Book, keyed by the Book's
 * kind: a CFI in an EPUB, a PDF location in a PDF (see CONTEXT.md).
 */
export type BookLocation = SyncedLocation;

/**
 * Where text is in a Book (a Highlight's, a Search match's), keyed by the
 * Book's kind: a range CFI in an EPUB, two PDF locations in a PDF.
 */
export type TextRange = { kind: "epub"; cfi: RangeCfi } | Extract<SyncedRange, { kind: "pdf" }>;

/** The EPUB branch of something keyed by Book kind. */
export type InEpub<T> = Extract<T, { kind: "epub" }>;

/** The PDF branch of something keyed by Book kind. */
export type InPdf<T> = Extract<T, { kind: "pdf" }>;

/**
 * The EPUB branch as stored: kind optional, since records stored before Book
 * kinds have none.
 */
// shortcut: the Library's EPUB inputs (recordPosition, addBookmark, addHighlight) reuse this, so callers may leave kind out; require it once addBookmark and addHighlight take PDF locations (#159, #161).
export type StoredEpub<T extends { kind: "epub" }> = Omit<T, "kind"> & { kind?: "epub" };

/**
 * The kind of location a stored Highlight, Bookmark or Reading position holds:
 * one without a kind is an EPUB's, and null is a kind this version can't read,
 * whose row is kept but left out of every read.
 */
export function storedKind(row: { kind?: unknown }): BookLocation["kind"] | null {
  const { kind = "epub" } = row;
  return kind === "epub" || kind === "pdf" ? kind : null;
}

/** Whether a stored row's location is in an EPUB (see storedKind). */
export function isStoredEpub<T extends { kind?: "epub" | "pdf" }>(
  row: T,
): row is Exclude<T, { kind: "pdf" }> {
  return storedKind(row) === "epub";
}

/** Where a stored Bookmark or Reading position of a readable kind is. */
export function locationOf(
  row: StoredEpub<InEpub<BookLocation>> | InPdf<BookLocation>,
): BookLocation {
  return row.kind === "pdf"
    ? { kind: "pdf", page: row.page, offset: row.offset }
    : { kind: "epub", cfi: row.cfi };
}
