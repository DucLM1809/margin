import { isRangeCfi, type RangeCfi } from "@margin/epub";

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
  /** Milliseconds since the epoch, strictly increasing within a library: the drawing order. */
  createdAt: number;
  /** Milliseconds since the epoch. */
  updatedAt: number;
}

/** What it takes to make a Highlight; the library adds its id and times. */
export type NewHighlight = Pick<Highlight, "bookId" | "cfi" | "colour" | "text">;

/** Highlights in the order they were made: the order they are drawn in, so the newest is on top. */
export function inDrawingOrder(highlights: readonly Highlight[]): Highlight[] {
  return [...highlights].sort((a, b) => a.createdAt - b.createdAt);
}

/** A Highlight from a stored row, or null when the row isn't a whole one. */
export function parseHighlight(stored: unknown): Highlight | null {
  if (typeof stored !== "object" || stored === null) return null;
  const field = (key: keyof Highlight): unknown =>
    key in stored ? Reflect.get(stored, key) : undefined;
  const [id, bookId, cfi, colour, text, createdAt, updatedAt] = [
    field("id"),
    field("bookId"),
    field("cfi"),
    field("colour"),
    field("text"),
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
  return { id, bookId, cfi, colour: knownColour, text, createdAt, updatedAt };
}
