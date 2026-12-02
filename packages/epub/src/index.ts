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
export { compareCfi, pageContaining } from "./positions";
export {
  PAGE_TURN_STYLES,
  showBook,
  type BookStyle,
  type BookView,
  type PageTurnStyle,
  type Relocation,
  type ScreenChange,
} from "./render";

/** What a file picker should accept: DRM-free EPUB 2 and EPUB 3 files. */
export const EPUB_FILE_ACCEPT = ".epub,application/epub+zip";
