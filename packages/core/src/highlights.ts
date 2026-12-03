/** The colours a Highlight can have (see CONTEXT.md). */
export const HIGHLIGHT_COLOURS = ["YELLOW", "GREEN", "PINK"] as const;
export type HighlightColour = (typeof HIGHLIGHT_COLOURS)[number];

/**
 * A saved text range in a Book with a colour (see CONTEXT.md). Highlights may
 * overlap and never merge; the newer is drawn on top.
 */
export interface Highlight {
  id: string;
  bookId: string;
  /** Range CFI of the highlighted text: its first character to just past its last. */
  cfi: string;
  colour: HighlightColour;
  /** The highlighted text as it was when highlighted, so it can be shown without the EPUB. */
  text: string;
  /** Milliseconds since the epoch, strictly increasing within a library: the drawing order. */
  createdAt: number;
  /** Milliseconds since the epoch. */
  updatedAt: number;
}

/** Highlights in the order they were made: the order they are drawn in, so the newest is on top. */
export function inDrawingOrder(highlights: readonly Highlight[]): Highlight[] {
  return [...highlights].sort((a, b) => a.createdAt - b.createdAt);
}
