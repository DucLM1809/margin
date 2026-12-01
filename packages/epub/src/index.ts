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
} from "./inspect";
export { PAGE_LENGTH, pageContaining } from "./positions";
export {
  BOOK_CONTENT_POLICY,
  showBook,
  SPREAD_MIN_WIDTH,
  type BookView,
  type ShowBookOptions,
} from "./render";

/** What a file picker should accept: DRM-free EPUB 2 and EPUB 3 files. */
export const EPUB_FILE_ACCEPT = ".epub,application/epub+zip";
