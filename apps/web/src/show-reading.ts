import type {
  BookLocation,
  PdfReading,
  ReadingBook,
  ScreenPlace,
  ScreenRange,
  TextRange,
} from "@margin/core";
import {
  showBook,
  SPREAD_MIN_WIDTH,
  type BookStyle,
  type BookView,
  type Relocation,
} from "@margin/epub";
import { PdfRejection, showPdf, type PdfStyle, type PdfZoom } from "@margin/pdf";

/** A Book shown in the reader, whatever its kind: the EPUB engine's view, moved by BookLocations. */
export type ReadingView = Omit<BookView, "goTo" | "follow" | "showSearchMatch"> & {
  goTo(location: BookLocation): Promise<void>;
  follow(location: BookLocation): Promise<void>;
  /** Null in an EPUB Book, whose text size does that. */
  zoom: PdfZoom | null;
  showSearchMatch(match: TextRange): void;
};

/** A Screen the reader moved to. */
export interface ShownScreen extends Pick<Relocation, "cause" | "atEnd"> {
  location: BookLocation;
  place: ScreenPlace;
  /** Its ends and text, to bookmark it by; null in a PDF Book, which has no Bookmarks yet (#159). */
  range: (ScreenRange & { text: string }) | null;
}

/** Whether a Book couldn't be shown because the PDF engine didn't load, which says nothing about its file. */
export function isEngineProblem({
  reading,
  error,
}: {
  reading: ReadingBook;
  error: unknown;
}): boolean {
  return reading.kind === "pdf" && !(error instanceof PdfRejection);
}

/** Show a Book with the engine for its kind; the PDF engine loads only here and on Import (ADR-0010). */
export async function showReading({
  reading,
  container,
  style,
  onRelocate,
}: {
  reading: ReadingBook;
  container: HTMLElement;
  style: BookStyle;
  onRelocate: (screen: ShownScreen) => void;
}): Promise<ReadingView> {
  if (reading.kind === "pdf") return showPdfReading({ reading, container, style, onRelocate });
  const view = await showBook({
    file: reading.file,
    container,
    position: reading.position,
    style,
    onRelocate: ({ cfi, end, text, cause, atEnd }) =>
      onRelocate({
        location: { kind: "epub", cfi },
        place: reading.locate(cfi),
        range: { start: cfi, end, text },
        cause,
        atEnd,
      }),
  });
  // A location of another kind than the Book's names no place in it.
  return {
    ...view,
    zoom: null,
    goTo: async (at) => (at.kind === "epub" ? view.goTo(at.cfi) : undefined),
    follow: async (at) => (at.kind === "epub" ? view.follow(at.cfi) : undefined),
    showSearchMatch: (match) => {
      if (match.kind === "epub") view.showSearchMatch(match.cfi);
    },
  };
}

async function showPdfReading({
  reading,
  container,
  style,
  onRelocate,
}: {
  reading: PdfReading;
  container: HTMLElement;
  style: BookStyle;
  onRelocate: (screen: ShownScreen) => void;
}): Promise<ReadingView> {
  const view = await showPdf({
    file: reading.file,
    container,
    page: reading.position?.page ?? null,
    style: pdfStyleOf(style),
    spreadMinWidth: SPREAD_MIN_WIDTH,
    onRelocate: ({ page, cause, atEnd }) =>
      onRelocate({
        location: { kind: "pdf", page, offset: 0 },
        place: reading.locate(page),
        range: null,
        cause,
        atEnd,
      }),
  });
  return {
    zoom: view.zoom,
    next: () => view.next(),
    prev: () => view.prev(),
    goTo: async (at) => (at.kind === "pdf" ? view.goTo(at.page) : undefined),
    follow: async (at) => (at.kind === "pdf" ? view.follow(at.page) : undefined),
    setStyle: (next) => {
      view.setStyle(pdfStyleOf(next));
      return Promise.resolve();
    },
    destroy: () => view.destroy(),
    // Curl shows as Fade in a PDF, so there is no page to hold.
    grabPage: () => null,
    showSearchMatch: (match) => {
      if (match.kind !== "pdf") return;
      const { start, end } = match;
      view.showSearchMatch({ page: start.page, from: start.offset, to: end.offset });
    },
    clearSearchMatch: () => view.clearSearchMatch(),
    // A PDF's text can't be selected or highlighted yet (#161).
    select: () => null,
    selectWords: () => null,
    wordsOnScreen: () => 0,
    clearSelection: () => {},
    setHighlights: () => {},
    highlightAt: () => null,
    highlightPlaces: () => [],
  };
}

/** Curl draws an EPUB's text, so in a PDF it shows as Fade. */
function pdfStyleOf({ tone, pageTurn, selection }: BookStyle): PdfStyle {
  return { night: tone === "dark", fade: pageTurn !== "none", selection };
}

/** Where a Page of a chapter starts, both counted from 1, given the Screen showing in that chapter. */
export function pageInChapterStart({
  reading,
  place,
  pageInChapter,
}: {
  reading: ReadingBook;
  place: ScreenPlace;
  pageInChapter: number;
}): BookLocation | null {
  const { chapter } = place;
  if (!chapter) return null;
  const page = place.page - chapter.page + pageInChapter;
  if (reading.kind === "pdf") return { kind: "pdf", page, offset: 0 };
  // The chapter's first Page may start in the chapter before: go to where this one starts.
  const cfi =
    pageInChapter <= 1
      ? (reading.chapters[chapter.number - 1]?.start ?? null)
      : reading.pageStart(page);
  return cfi === null ? null : { kind: "epub", cfi };
}
