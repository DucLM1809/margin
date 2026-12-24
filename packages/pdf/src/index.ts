/**
 * Margin's PDF engine. Wraps pdf.js; nothing outside this package talks to
 * pdf.js directly. This entry is light: pdf.js itself loads only when a PDF is
 * read (ADR-0010).
 */
import type { InspectOptions, PdfFacts } from "./pdf-engine";

export type { InspectOptions, PdfChapter, PdfFacts } from "./pdf-engine";
export { PdfRejection, type PdfRejectionCode } from "./rejection";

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
 * hash. Rejects with a PdfRejection for a file that can't become a Book, and
 * with any other error when pdf.js couldn't be loaded.
 */
export async function inspectPdf(file: Blob, options: InspectOptions = {}): Promise<PdfFacts> {
  const engine = await import("./pdf-engine");
  return engine.inspectPdf(file, options);
}
