// Embedded scripts never run: only pdf.js's `pdf.sandbox` module runs them, and it is never loaded (ADR-0010).
import { PasswordException, type PDFDocumentProxy } from "pdfjs-dist";
import type { InspectOptions, PdfRejectionCode, ShowPdfOptions } from "./index";
import { EngineFileMissing, openPdf, type OpenedPdf } from "./open-pdf";
import { pageTexts, type PdfPageText } from "./page-text";
import { viewPdf, type PdfView } from "./pdf-view";

/** One entry in a PDF's outline, in the outline's order. */
export interface PdfChapter {
  title: string;
  /** Nesting level in the outline; 0 is top level. */
  depth: number;
  /** The Page its destination points to (1-based). */
  page: number;
}

/** What Margin learns about a Book by reading its PDF file. */
export interface PdfFacts {
  title: string | null;
  author: string | null;
  language: string | null;
  chapters: PdfChapter[];
  pageCount: number;
  /** SHA-256 of the file bytes, lowercase hex. */
  contentHash: string;
  /** The first Page as an image, or null when it can't be drawn. */
  cover: Blob | null;
}

/** Values, not a thrown class, so this chunk imports nothing from the app's own and keeps its name across deploys. */
export type PdfInspection =
  | { status: "read"; facts: PdfFacts }
  | { status: "not-loaded"; cause: unknown }
  | { status: "rejected"; code: PdfRejectionCode; cause?: unknown };

const COVER = { width: 640, height: 960 };

export async function inspect(
  file: Blob,
  { onProgress = () => {} }: InspectOptions,
): Promise<PdfInspection> {
  const bytes = await file.arrayBuffer();
  const contentHash = await sha256(bytes);
  const opened = openPdf(bytes);
  try {
    const reading = readPdf({
      opened,
      contentHash,
      onProgress: (fraction) => {
        opened.progressed();
        onProgress(fraction);
      },
    });
    return await Promise.race([reading, opened.failed]);
  } catch (error) {
    if (error instanceof EngineFileMissing) return { status: "not-loaded", cause: error };
    throw error;
  } finally {
    await opened.close();
  }
}

/** A PDF Book shown, or why its file can't be. */
export type PdfShowing =
  | { status: "shown"; view: PdfView }
  | { status: "rejected"; code: PdfRejectionCode; cause: unknown };

/**
 * Show a PDF file, read in a worker of its own. Rejects when the worker
 * doesn't load or dies, which says nothing about the PDF.
 */
export async function show({ file, ...options }: ShowPdfOptions): Promise<PdfShowing> {
  const opened = openPdf(await file.arrayBuffer());
  try {
    const loaded = await Promise.race([
      opened.task.promise.then(
        (pdf) => ({ pdf }),
        (cause: unknown) => ({ cause }),
      ),
      opened.failed,
    ]);
    if ("cause" in loaded) {
      await opened.close();
      const { cause } = loaded;
      return { status: "rejected", code: isLocked(cause) ? "locked" : "damaged", cause };
    }
    opened.settled();
    const view = await viewPdf({ ...options, opened, pdf: loaded.pdf });
    // Character maps that didn't load leave text out of the Pages.
    if (opened.missing.includes("cMapUrl")) {
      view.destroy();
      throw new EngineFileMissing();
    }
    return { status: "shown", view };
  } catch (error) {
    await opened.close();
    throw error;
  }
}

/** Read a PDF's text, Page by Page, in a worker of its own. */
export async function* readText(file: Blob): AsyncGenerator<PdfPageText> {
  const opened = openPdf(await file.arrayBuffer());
  try {
    const pages = pageTexts(await Promise.race([opened.task.promise, opened.failed]));
    for (;;) {
      const next = await Promise.race([pages.next(), opened.failed]);
      if (next.done) break;
      opened.progressed();
      yield next.value;
    }
    // Character maps that didn't load leave text out, which would pass for no matches.
    if (opened.missing.includes("cMapUrl")) throw new EngineFileMissing();
  } finally {
    await opened.close();
  }
}

async function readPdf({
  opened,
  contentHash,
  onProgress,
}: {
  opened: OpenedPdf;
  contentHash: string;
  onProgress: (fraction: number) => void;
}): Promise<PdfInspection> {
  const { task, missing } = opened;
  try {
    const pdf = await task.promise;
    const pages = await countPages({ pdf, onProgress });
    // Character maps that didn't load leave text out, which would pass for a scan.
    if (missing.includes("cMapUrl")) throw new EngineFileMissing();
    // pdf.js cuts a PDF with a broken page list short, at the Page it can't read.
    if (!pages.isLastReadable) return { status: "rejected", code: "damaged" };
    if (pages.withText * 2 < pdf.numPages) return { status: "rejected", code: "scanned" };
    const cover = await drawCover(pdf).catch(() => null);
    return {
      status: "read",
      facts: {
        ...(await readMetadata(pdf)),
        chapters: await readOutline(pdf),
        pageCount: pdf.numPages,
        contentHash,
        // Drawn without one of its files, it may be blank.
        cover: missing.length === 0 ? cover : null,
      },
    };
  } catch (error) {
    if (error instanceof EngineFileMissing) throw error;
    return { status: "rejected", code: isLocked(error) ? "locked" : "damaged", cause: error };
  }
}

/** Needs a password, or uses encryption pdf.js doesn't know: a store's DRM, or a certificate. */
function isLocked(error: unknown): boolean {
  if (error instanceof PasswordException) return true;
  return (
    error instanceof Error &&
    /unknown encryption method|unsupported encryption algorithm/.test(error.message)
  );
}

/** How many Pages have text, and whether the last one can be read at all. */
async function countPages({
  pdf,
  onProgress,
}: {
  pdf: PDFDocumentProxy;
  onProgress: (fraction: number) => void;
}): Promise<{ withText: number; isLastReadable: boolean }> {
  let withText = 0;
  let isLastReadable = false;
  for (let number = 1; number <= pdf.numPages; number++) {
    isLastReadable = false;
    try {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      isLastReadable = true;
      if (items.some((item) => "str" in item && item.str.trim() !== "")) withText++;
      page.cleanup();
    } catch {
      // One broken Page isn't worth losing the Book for: it counts as one without text.
    }
    onProgress(number / pdf.numPages);
  }
  return { withText, isLastReadable };
}

async function readMetadata(
  pdf: PDFDocumentProxy,
): Promise<Pick<PdfFacts, "title" | "author" | "language">> {
  // Typed as a bare object by pdf.js, and written by whoever made the file.
  const info: object = (await pdf.getMetadata()).info;
  const read = new Map<string, unknown>(Object.entries(info));
  return {
    title: textOf(read.get("Title")),
    author: textOf(read.get("Author")),
    language: textOf(read.get("Language")),
  };
}

function textOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.replace(/[\p{Cc}\s]+/gu, " ").trim() || null;
}

type OutlineItem = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>[number];

async function readOutline(pdf: PDFDocumentProxy): Promise<PdfChapter[]> {
  // An outline that can't be read isn't worth losing the Book for.
  const outline: OutlineItem[] | null = await pdf.getOutline().catch(() => null);
  const chapters: PdfChapter[] = [];
  for (const { item, depth } of flatten(outline ?? [])) {
    const page = await pageOf({ pdf, dest: item.dest });
    if (page !== null) chapters.push({ title: textOf(item.title) ?? "", depth, page });
  }
  return chapters;
}

function* flatten(
  items: readonly OutlineItem[],
  depth = 0,
): Generator<{ item: OutlineItem; depth: number }> {
  for (const item of items) {
    yield { item, depth };
    yield* flatten(item.items, depth + 1);
  }
}

async function pageOf({
  pdf,
  dest,
}: {
  pdf: PDFDocumentProxy;
  dest: OutlineItem["dest"];
}): Promise<number | null> {
  try {
    const explicit: unknown[] | null =
      typeof dest === "string" ? await pdf.getDestination(dest) : dest;
    const target = explicit?.[0];
    // A page's reference, or (in some files) its index.
    const index = isPageReference(target) ? await pdf.getPageIndex(target) : target;
    return typeof index === "number" && index >= 0 && index < pdf.numPages ? index + 1 : null;
  } catch {
    return null;
  }
}

function isPageReference(value: unknown): value is { num: number; gen: number } {
  return (
    typeof value === "object" &&
    value !== null &&
    "num" in value &&
    typeof value.num === "number" &&
    "gen" in value &&
    typeof value.gen === "number"
  );
}

async function drawCover(pdf: PDFDocumentProxy): Promise<Blob | null> {
  const page = await pdf.getPage(1);
  const size = page.getViewport({ scale: 1 });
  const scale = Math.min(COVER.width / size.width, COVER.height / size.height);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  // Other intents draw on animation frames, which a hidden tab never gets: the queue would stall.
  await page.render({ canvas, viewport, intent: "print" }).promise;
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
}

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
