import type { RangeCfi } from "@margin/epub";
import type { SyncedLocation, SyncedRange } from "./api/sync";

/**
 * Where a Reading position or Bookmark is in its Book, keyed by the Book's
 * kind: a CFI in an EPUB, a PDF location in a PDF (see CONTEXT.md).
 */
export type Location = SyncedLocation;

/**
 * Where text is in a Book (a Highlight's, a Search match's), keyed by the
 * Book's kind: a range CFI in an EPUB, two PDF locations in a PDF.
 */
export type TextRange = { kind: "epub"; cfi: RangeCfi } | Extract<SyncedRange, { kind: "pdf" }>;

/** The EPUB branch of something keyed by Book kind: the one kind this version reads. */
export type InEpub<T> = Extract<T, { kind: "epub" }>;

/**
 * The EPUB branch as the EPUB reader hands it over and the library stores it:
 * its CFI at the top, its kind optional. A record stored before Book kinds
 * has none, and reads as an EPUB's; records of other kinds are parked
 * (`UnknownLocationRecord`), never stored beside these.
 */
export type StoredEpub<T extends { kind: "epub" }> = Omit<T, "kind"> & { kind?: "epub" };
