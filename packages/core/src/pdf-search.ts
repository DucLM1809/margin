import {
  findIn,
  LINE_END_HYPHEN,
  ParagraphBuilder,
  type HitText,
  type TextHits,
} from "@margin/epub";
import { readPdfText, type PdfPageText } from "@margin/pdf";
import type { InPdf, TextRange } from "./locations";

/** A PDF's text, ready to search as often as needed. */
export interface SearchablePdf {
  find(query: string): TextHits<InPdf<TextRange> & HitText>;
}

const LINE_END_HYPHENS = /(?<=[\p{L}\p{N}])[-\u2010\u00ad]\n(?=[\p{L}\p{N}])/gu;

/** Line breaks in Chinese and Japanese, written with no spaces between words. */
const SPACELESS_BREAKS =
  /(?<=[\u3001-\u9fff\uf900-\ufaff\uff01-\uff60])\n(?=[\u3001-\u9fff\uf900-\ufaff\uff01-\uff60])/g;

const ZERO_WIDTH_SPACE = "\u200b";

/** A Page's text as it is searched: words run on over line breaks. As long as before, so offsets hold. */
function acrossLines(text: string): string {
  return text
    .replace(LINE_END_HYPHENS, LINE_END_HYPHEN + ZERO_WIDTH_SPACE)
    .replace(SPACELESS_BREAKS, ZERO_WIDTH_SPACE);
}

/**
 * Selected text of a PDF as it is quoted: its lines run on, as they are a line
 * of the Page each, not a paragraph. A word broken by a hyphen keeps it, as in
 * a Search match.
 */
export function quoteOfPdf(text: string): string {
  return text
    .replace(LINE_END_HYPHENS, "-")
    .replace(SPACELESS_BREAKS, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();
}

/**
 * Read a PDF's text to search it. It has no paragraphs to keep apart, so each
 * Page is searched as one, and a match never runs from one Page into the next.
 */
export async function readSearchablePdf(file: Blob): Promise<SearchablePdf> {
  // shortcut: keeps every character's offset, about 40 MB for 1 million characters; keep only the folded text, and build a Page's offsets on a match, if very long PDFs run phones out of memory.
  const builder = new ParagraphBuilder<PdfPageText & { data: string }>();
  // Folded as each Page arrives, so a long Book never holds up the app.
  for await (const page of readPdfText(file)) {
    builder.add({ source: { ...page, data: acrossLines(page.text) }, block: null });
    builder.end();
  }
  const { paragraphs } = builder;
  return {
    find: (query) =>
      findIn({
        paragraphs,
        query,
        placeOf: ({ first, last }): InPdf<TextRange> => ({
          kind: "pdf",
          start: { page: first.source.page, offset: first.start },
          end: { page: last.source.page, offset: last.end },
        }),
      }),
  };
}
