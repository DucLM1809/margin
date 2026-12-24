/**
 * Why a PDF can't become a Book: it can't be read, it needs a password, or it
 * is a scan (most of its pages have no text).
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
