import {
  quoteOfPdf,
  type BookLocation,
  type PdfReading,
  type ReadingBook,
  type ScreenPlace,
  type ScreenRange,
  type TextRange,
} from "@margin/core";
import {
  showBook,
  SPREAD_MIN_WIDTH,
  type BookStyle,
  type BookView,
  type Relocation,
  type TextSelection,
} from "@margin/epub";
import { PdfRejection, showPdf, type PdfSelection, type PdfStyle, type PdfZoom } from "@margin/pdf";

/** Text selected on the Screen showing, and where that is in its Book. */
export type SelectedText = TextRange & Pick<TextSelection, "text" | "box">;

/** A Highlight to draw, filled with a CSS colour. */
export type DrawnHighlight = TextRange & { id: string; fill: string };

/** A Book shown in the reader, whatever its kind: the EPUB engine's view, moved by BookLocations. */
export type ReadingView = Omit<
  BookView,
  "goTo" | "follow" | "showSearchMatch" | "select" | "selectWords" | "setHighlights"
> & {
  goTo(location: BookLocation): Promise<void>;
  follow(location: BookLocation): Promise<void>;
  /** Null in an EPUB Book, whose text size does that. */
  zoom: PdfZoom | null;
  showSearchMatch(match: TextRange): void;
  select(...span: Parameters<BookView["select"]>): SelectedText | null;
  selectWords(...span: Parameters<BookView["selectWords"]>): SelectedText | null;
  setHighlights(highlights: readonly DrawnHighlight[]): void;
};

/** A Screen the reader moved to. */
export interface ShownScreen extends Pick<Relocation, "text" | "cause" | "atEnd"> {
  location: BookLocation;
  place: ScreenPlace;
  range: ScreenRange;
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
  onZoom,
}: {
  reading: ReadingBook;
  container: HTMLElement;
  style: BookStyle;
  onRelocate: (screen: ShownScreen) => void;
  /** Called each time a PDF Book's Pages are zoomed or moved. */
  onZoom: () => void;
}): Promise<ReadingView> {
  if (reading.kind === "pdf")
    return showPdfReading({ reading, container, style, onRelocate, onZoom });
  const view = await showBook({
    file: reading.file,
    container,
    position: reading.position,
    style,
    onRelocate: ({ cfi, end, text, cause, atEnd }) =>
      onRelocate({
        location: { kind: "epub", cfi },
        place: reading.locate(cfi),
        range: { kind: "epub", start: cfi, end },
        text,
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
    select: (span) => selectedInEpub(view.select(span)),
    selectWords: (span) => selectedInEpub(view.selectWords(span)),
    setHighlights: (highlights) =>
      view.setHighlights(highlights.flatMap((drawn) => (drawn.kind === "epub" ? [drawn] : []))),
  };
}

function selectedInEpub(selection: TextSelection | null): SelectedText | null {
  return selection && { ...selection, kind: "epub" };
}

async function showPdfReading({
  reading,
  container,
  style,
  onRelocate,
  onZoom,
}: {
  reading: PdfReading;
  container: HTMLElement;
  style: BookStyle;
  onRelocate: (screen: ShownScreen) => void;
  onZoom: () => void;
}): Promise<ReadingView> {
  const view = await showPdf({
    file: reading.file,
    container,
    page: reading.position?.page ?? null,
    style: pdfStyleOf(style),
    spreadMinWidth: SPREAD_MIN_WIDTH,
    onRelocate: ({ page, lastPage, text, cause, atEnd }) =>
      onRelocate({
        location: { kind: "pdf", page, offset: 0 },
        place: reading.locate(page),
        range: { kind: "pdf", first: page, last: lastPage },
        text,
        cause,
        atEnd,
      }),
    onZoom,
  });
  return {
    ...view,
    goTo: async (at) => (at.kind === "pdf" ? view.goTo(at.page) : undefined),
    follow: async (at) => (at.kind === "pdf" ? view.follow(at.page) : undefined),
    setStyle: (next) => {
      view.setStyle(pdfStyleOf(next));
      return Promise.resolve();
    },
    // Curl shows as Fade in a PDF, so there is no page to hold.
    grabPage: () => null,
    showSearchMatch: (match) => {
      if (match.kind === "pdf") view.showSearchMatch(match);
    },
    select: (span) => selectedInPdf(view.select(span)),
    selectWords: (span) => selectedInPdf(view.selectWords(span)),
    setHighlights: (highlights) =>
      view.setHighlights(highlights.flatMap((drawn) => (drawn.kind === "pdf" ? [drawn] : []))),
  };
}

function selectedInPdf(selection: PdfSelection | null): SelectedText | null {
  return selection && { ...selection, kind: "pdf", text: quoteOfPdf(selection.text) };
}

/** Curl draws an EPUB's text, so in a PDF it shows as Fade. */
function pdfStyleOf({ tone, pageTurn, selection }: BookStyle): PdfStyle {
  return { night: tone === "dark", fade: pageTurn !== "none", selection };
}

/** Where a chapter (by its number in the contents, from 1) starts. */
export function chapterStart({
  reading,
  number,
}: {
  reading: ReadingBook;
  number: number;
}): BookLocation | null {
  if (reading.kind === "pdf") {
    const chapter = reading.chapters[number - 1];
    return chapter ? { kind: "pdf", page: chapter.page, offset: 0 } : null;
  }
  const chapter = reading.chapters[number - 1];
  return chapter ? { kind: "epub", cfi: chapter.start } : null;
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
  // An EPUB chapter's first Page may start in the chapter before: go to where this one starts.
  if (pageInChapter <= 1) return chapterStart({ reading, number: chapter.number });
  const page = place.page - chapter.page + pageInChapter;
  if (reading.kind === "pdf") return { kind: "pdf", page, offset: 0 };
  const cfi = reading.pageStart(page);
  return cfi === null ? null : { kind: "epub", cfi };
}
