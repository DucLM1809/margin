import { strToU8, zipSync } from "fflate";

export interface SyntheticChapter {
  title: string;
  /** Body markup of the chapter's XHTML document. */
  body: string;
  /** Whether the contents (nav) list the chapter; defaults to true. */
  inContents?: boolean;
  /** More contents entries after the chapter's, each pointing at an element id in its body. */
  sections?: { title: string; id: string }[];
}

export interface SyntheticBook {
  title?: string;
  author?: string;
  language?: string;
  chapters: SyntheticChapter[];
  filename?: string;
  /** Lines added to the OPF's metadata. */
  metadata?: string;
  /** More files in the zip, by path. */
  extraFiles?: Record<string, string>;
}

/**
 * Build a minimal, valid EPUB 3 in memory, so a test can state exactly what
 * text a Book holds. It has no cover image.
 */
export function buildEpub({
  title,
  author,
  language = "en",
  chapters,
  filename = "synthetic.epub",
  metadata = "",
  extraFiles = {},
}: SyntheticBook): File {
  const manifest = chapters
    .map((_, i) => `<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`)
    .join("");
  const spine = chapters.map((_, i) => `<itemref idref="c${i}"/>`).join("");
  const nav = chapters
    .map((chapter, i) => {
      const own =
        chapter.inContents === false ? "" : `<li><a href="c${i}.xhtml">${chapter.title}</a></li>`;
      const sections = (chapter.sections ?? [])
        .map(({ title, id }) => `<li><a href="c${i}.xhtml#${id}">${title}</a></li>`)
        .join("");
      return own + sections;
    })
    .join("");

  const files: Record<string, Uint8Array> = {
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8(
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    ),
    "OEBPS/content.opf": strToU8(
      `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:${crypto.randomUUID()}</dc:identifier>${title ? `<dc:title>${title}</dc:title>` : ""}${author ? `<dc:creator>${author}</dc:creator>` : ""}<dc:language>${language}</dc:language><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>${metadata}</metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${manifest}</manifest><spine>${spine}</spine></package>`,
    ),
    "OEBPS/nav.xhtml": strToU8(
      xhtml(`<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><ol>${nav}</ol></nav>`),
    ),
  };
  chapters.forEach((chapter, i) => {
    files[`OEBPS/c${i}.xhtml`] = strToU8(xhtml(chapter.body));
  });
  for (const [path, content] of Object.entries(extraFiles)) files[path] = strToU8(content);

  // mimetype must come first and be stored uncompressed.
  const zipped = zipSync(files, { level: 0 });
  return new File([new Uint8Array(zipped)], filename, { type: "application/epub+zip" });
}

function xhtml(body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${body}</body></html>`;
}

/** Text of exactly `length` characters, with no whitespace to collapse. */
export const text = (length: number) => "a".repeat(length);

/**
 * CFI of the character at `offset` in the one paragraph of spine item `spine`
 * (0-based) of a Book made by buildEpub: package > spine is /6, itemref n is
 * /(2n + 2); html > body is /4, body > p is /2, p > text is /1.
 */
export const cfiAt = ({ spine, offset }: { spine: number; offset: number }) =>
  `epubcfi(/6/${2 * spine + 2}!/4/2/1:${offset})`;
