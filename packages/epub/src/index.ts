/**
 * Margin's EPUB engine. Wraps foliate-js; nothing outside this package talks
 * to foliate-js directly.
 */
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- foliate-js ships no types
/// <reference path="./foliate.d.ts" />

export {
  EpubRejection,
  inspectEpub,
  type BookFacts,
  type Chapter,
  type EpubRejectionCode,
  type InspectOptions,
} from "./inspect";
export type { HeldPage, TurnDirection } from "./curl";
export { textOf, type Box, type Point } from "./overlay";
export { compareCfi, isRangeCfi, pageContaining, type RangeCfi } from "./positions";
export {
  findIn,
  isSearchable,
  LINE_END_HYPHEN,
  ParagraphBuilder,
  readSearchableText,
  SEARCH_LIMIT,
  type HitText,
  type Paragraph,
  type SearchableText,
  type TextHit,
  type TextHits,
} from "./search";
export {
  CONTENTS_PANEL_WIDTH,
  DESKTOP_MIN_WIDTH,
  MARGIN_COLUMN_WIDTH,
  MARGIN_NOTES_MIN_WIDTH,
  PAGE_TURN_STYLES,
  showBook,
  SPREAD_MIN_WIDTH,
  WIDE_MIN_WIDTH,
  type BookStyle,
  type BookView,
  type DrawnHighlight,
  type HighlightHit,
  type HighlightPlace,
  type PageTurnStyle,
  type Relocation,
  type ScreenChange,
  type TextSelection,
} from "./render";

/** What a file picker should accept: DRM-free EPUB 2 and EPUB 3 files. */
export const EPUB_FILE_ACCEPT = ".epub,application/epub+zip";
