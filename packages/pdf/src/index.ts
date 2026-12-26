/**
 * Margin's PDF engine. Wraps pdf.js; nothing outside this package talks to
 * pdf.js directly. This entry is light: pdf.js itself loads only when a PDF is
 * read (ADR-0010).
 */
import type { PdfFacts } from "./pdf-engine";
import type { PdfPageText } from "./page-text";
import type { PdfView, ViewPdfOptions } from "./pdf-view";

export type { PdfChapter, PdfFacts } from "./pdf-engine";
export type { PdfPageText } from "./page-text";
export type { PdfHighlight, PdfRange, PdfSelection } from "./pdf-marks";
export type { PdfScreen, PdfStyle, PdfView } from "./pdf-view";
export type { PdfZoom } from "./pdf-zoom";

/**
 * Why a PDF can't become a Book: it can't be read, it needs a password or key,
 * or it is a scan (most of its pages have no text).
 */
export type PdfRejectionCode = "damaged" | "locked" | "scanned";

export class PdfRejection extends Error {
  constructor(
    readonly code: PdfRejectionCode,
    options?: ErrorOptions,
  ) {
    super(`PDF rejected: ${code}`, options);
    this.name = "PdfRejection";
  }
}

/** A file of the PDF engine's didn't load: offline, or gone since a deploy replaced it. */
export class PdfEngineNotLoaded extends Error {
  constructor(options?: ErrorOptions) {
    super("The PDF engine didn't load", options);
    this.name = "PdfEngineNotLoaded";
  }
}

export interface InspectOptions {
  /** Called as the Pages are read, with the share read so far, from 0 to 1. */
  onProgress?: (fraction: number) => void;
}

export interface ShowPdfOptions extends ViewPdfOptions {
  /** The PDF file. */
  file: Blob;
}

/** What a file picker should accept: PDF files. */
export const PDF_FILE_ACCEPT = ".pdf,application/pdf";

/** The header may follow some other bytes, but comes within this many. */
const HEADER_WITHIN = 1024;

/** Whether a file's own bytes say it is a PDF, whatever its name. */
export async function isPdf(file: Blob): Promise<boolean> {
  const head = await file.slice(0, HEADER_WITHIN).arrayBuffer();
  return new TextDecoder("latin1").decode(head).includes("%PDF-");
}

/**
 * Read a PDF file: its metadata, outline, Page count, first Page and content
 * hash. Rejects with a PdfRejection for a file that can't become a Book, with
 * PdfEngineNotLoaded when pdf.js couldn't be loaded, and with any other error
 * when it stopped working.
 */
export async function inspectPdf(file: Blob, options: InspectOptions = {}): Promise<PdfFacts> {
  const engine = await import("./pdf-engine").catch((cause: unknown) => {
    throw new PdfEngineNotLoaded({ cause });
  });
  const outcome = await engine.inspect(file, options);
  switch (outcome.status) {
    case "read":
      return outcome.facts;
    case "rejected":
      throw new PdfRejection(outcome.code, { cause: outcome.cause });
    case "not-loaded":
      throw new PdfEngineNotLoaded({ cause: outcome.cause });
    default: {
      const _exhaustive: never = outcome;
      return _exhaustive;
    }
  }
}

/** Read a PDF file's text, Page by Page. Throws when it can't be read, or pdf.js can't be loaded. */
export async function* readPdfText(file: Blob): AsyncGenerator<PdfPageText> {
  const engine = await import("./pdf-engine");
  yield* engine.readText(file);
}

/**
 * Show a PDF file in Screens inside a container element. Rejects with a
 * PdfRejection for a file that can't be shown, and with any other error when
 * pdf.js couldn't be loaded or stopped working.
 */
export async function showPdf(options: ShowPdfOptions): Promise<PdfView> {
  const engine = await import("./pdf-engine");
  const showing = await engine.show(options);
  if (showing.status === "rejected") {
    throw new PdfRejection(showing.code, { cause: showing.cause });
  }
  return showing.view;
}
