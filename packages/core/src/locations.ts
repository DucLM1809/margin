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

/** The EPUB branch of something keyed by Book kind: the one kind this version reads. */
export type InEpub<T> = Extract<T, { kind: "epub" }>;

/**
 * The EPUB branch as stored: kind optional, since records stored before Book
 * kinds have none. Other kinds are parked (`UnknownLocationRecord`).
 */
// shortcut: the Library's EPUB inputs (recordPosition, addBookmark, addHighlight) reuse this, so callers may leave kind out; require it once PDF Books are readable.
export type StoredEpub<T extends { kind: "epub" }> = Omit<T, "kind"> & { kind?: "epub" };
