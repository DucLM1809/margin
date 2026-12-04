import { isRangeCfi, type RangeCfi } from "@margin/epub";
import type { Book } from "./book";

/** The colours a Highlight can have (see CONTEXT.md). */
export const HIGHLIGHT_COLOURS = ["YELLOW", "GREEN", "PINK"] as const;
export type HighlightColour = (typeof HIGHLIGHT_COLOURS)[number];

/** A Highlight's id: a UUID made on the Device that made the Highlight. */
export type HighlightId = string & { readonly __brand: "HighlightId" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a string is a Highlight id: a UUID. */
export function isHighlightId(value: string): value is HighlightId {
  return UUID.test(value);
}

/**
 * A saved text range in a Book with a colour (see CONTEXT.md). Highlights may
 * overlap and never merge; the newer is drawn on top.
 */
export interface Highlight {
  id: HighlightId;
  bookId: string;
  /** The highlighted text, from its first character to just past its last. */
  cfi: RangeCfi;
  colour: HighlightColour;
  /** The highlighted text as it was when highlighted, so it can be shown without the EPUB. */
  text: string;
  /** The Highlight's one Note (see CONTEXT.md): never blank, or null when it has none. */
  note: string | null;
  /** Milliseconds since the epoch, strictly increasing within a library: the drawing order. */
  createdAt: number;
  /** Milliseconds since the epoch. */
  updatedAt: number;
}

/** What it takes to make a Highlight; the library adds its id and times. */
export type NewHighlight = Pick<Highlight, "bookId" | "cfi" | "colour" | "text">;

/** Where a Highlight's text starts in its Book: the same on every Device (ADR-0002). */
export interface HighlightPlace {
  /** The Page its text starts on (ADR-0002). */
  page: number;
  /** Number of the chapter its text starts in (from 1), or null before the first chapter. */
  chapter: number | null;
}

/** A Highlight with where it is in its Book, for showing it without opening the Book. */
export interface PlacedHighlight extends Highlight {
  /** Where its text starts, or null when it was never placed and the Book's text isn't here. */
  place: HighlightPlace | null;
}

/** One Book's Highlights, as Notes & highlights lists them. */
export interface HighlightGroup {
  book: Pick<Book, "id" | "title" | "author">;
  /** Whether the Book was Removed: its Highlights stay, but its file is no longer on this Device. */
  removed: boolean;
  /** In the order of the Book's text; never empty. */
  highlights: PlacedHighlight[];
}

/** How many Highlights some groups hold together. */
export function highlightCount(groups: readonly HighlightGroup[]): number {
  return groups.reduce((count, { highlights }) => count + highlights.length, 0);
}

/** Groups in the order of their most recent Highlight, the latest first. */
export function byLatestHighlight(groups: readonly HighlightGroup[]): HighlightGroup[] {
  const latest = (group: HighlightGroup) =>
    Math.max(...group.highlights.map(({ createdAt }) => createdAt));
  return [...groups].sort((a, b) => latest(b) - latest(a));
}

/** Highlights in the order they were made: the order they are drawn in, so the newest is on top. */
export function inDrawingOrder(highlights: readonly Highlight[]): Highlight[] {
  return [...highlights].sort((a, b) => a.createdAt - b.createdAt);
}

/** A Highlight from a stored row, or null when the row isn't a whole one. */
export function parseHighlight(stored: unknown): Highlight | null {
  if (typeof stored !== "object" || stored === null) return null;
  const field = (key: keyof Highlight): unknown =>
    key in stored ? Reflect.get(stored, key) : undefined;
  const [id, bookId, cfi, colour, text, note, createdAt, updatedAt] = [
    field("id"),
    field("bookId"),
    field("cfi"),
    field("colour"),
    field("text"),
    field("note"),
    field("createdAt"),
    field("updatedAt"),
  ];
  const knownColour = HIGHLIGHT_COLOURS.find((choice) => choice === colour);
  if (
    typeof id !== "string" ||
    !isHighlightId(id) ||
    typeof bookId !== "string" ||
    typeof cfi !== "string" ||
    !isRangeCfi(cfi) ||
    knownColour === undefined ||
    typeof text !== "string" ||
    typeof createdAt !== "number" ||
    typeof updatedAt !== "number"
  ) {
    return null;
  }
  // Highlights stored before Notes existed have no note field: they have no Note.
  const knownNote = typeof note === "string" ? noteOf(note) : null;
  return { id, bookId, cfi, colour: knownColour, text, note: knownNote, createdAt, updatedAt };
}

/**
 * The place kept on a stored Highlight row, taken when it was made; undefined
 * when the row keeps none (rows from before places were kept), null when the
 * Highlight couldn't be placed.
 */
export function storedPlace(stored: unknown): HighlightPlace | null | undefined {
  if (typeof stored !== "object" || stored === null || !("place" in stored)) return undefined;
  const place: unknown = stored.place;
  if (place === null) return null;
  if (typeof place !== "object" || !("page" in place) || !("chapter" in place)) return undefined;
  const { page, chapter } = place;
  if (typeof page !== "number" || (chapter !== null && typeof chapter !== "number")) {
    return undefined;
  }
  return { page, chapter };
}

/** The Note a reader wrote, or null when it is blank: a Note is never blank. */
export function noteOf(written: string): string | null {
  return written.trim() === "" ? null : written;
}
