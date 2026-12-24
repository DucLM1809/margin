import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

type TextContent = Awaited<ReturnType<PDFPageProxy["getTextContent"]>>;

/** One Page's text. */
export interface PdfPageText {
  /** The Page, from 1. */
  page: number;
  text: string;
}

/**
 * A Page's text, one line of it to a line: what the offset of a PDF location
 * counts in, so changing it moves every stored one.
 */
export function pageTextOf({ items }: Pick<TextContent, "items">): string {
  return items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join("");
}

/** The text of each Page in turn; one that is broken has none. */
export async function* pageTexts(pdf: PDFDocumentProxy): AsyncGenerator<PdfPageText> {
  for (let number = 1; number <= pdf.numPages; number++) {
    let text = "";
    try {
      const page = await pdf.getPage(number);
      text = pageTextOf(await page.getTextContent());
      page.cleanup();
    } catch {
      // As on Import, one broken Page counts as one without text.
    }
    yield { page: number, text };
  }
}
