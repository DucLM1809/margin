/**
 * The part of the engine that carries pdf.js, loaded on its own chunk when a
 * PDF is read. Embedded scripts never run: pdf.js runs them only in a separate
 * sandbox module (`pdf.sandbox`), which is never loaded here, and this version
 * has no `eval` (ADR-0010).
 */
import {
  getDocument,
  GlobalWorkerOptions,
  PasswordException,
  PDFWorker,
  VerbosityLevel,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import { PdfRejection } from "./rejection";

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

export interface InspectOptions {
  /** Called as the Pages are read, with the share read so far, from 0 to 1. */
  onProgress?: (fraction: number) => void;
}

/** The largest a cover is drawn, in pixels. */
const COVER = { width: 640, height: 960 };

GlobalWorkerOptions.workerSrc = new URL(
  "../node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).href;

/** Where a file pdf.js asks for is served; Vite lists each folder's files from the template. */
function assetUrl({ kind, filename }: AssetRequest): URL {
  const [, name, extension] = /^(.+)\.(\w+)$/.exec(filename) ?? [];
  switch (`${kind}.${extension}`) {
    case "cMapUrl.bcmap":
      return new URL(`../node_modules/pdfjs-dist/cmaps/${name}.bcmap`, import.meta.url);
    case "standardFontDataUrl.pfb":
      return new URL(`../node_modules/pdfjs-dist/standard_fonts/${name}.pfb`, import.meta.url);
    case "standardFontDataUrl.ttf":
      return new URL(`../node_modules/pdfjs-dist/standard_fonts/${name}.ttf`, import.meta.url);
    case "wasmUrl.wasm":
      return decoderUrl(filename);
    default:
      throw new Error(`No PDF engine file ${filename}`);
  }
}

/** Named one by one, so the script sandbox beside them (`quickjs-eval`) never ships. */
function decoderUrl(filename: string): URL {
  switch (filename) {
    case "openjpeg.wasm":
      return new URL("../node_modules/pdfjs-dist/wasm/openjpeg.wasm", import.meta.url);
    case "jbig2.wasm":
      return new URL("../node_modules/pdfjs-dist/wasm/jbig2.wasm", import.meta.url);
    case "qcms_bg.wasm":
      return new URL("../node_modules/pdfjs-dist/wasm/qcms_bg.wasm", import.meta.url);
    default:
      throw new Error(`No PDF engine file ${filename}`);
  }
}

interface AssetRequest {
  kind: "cMapUrl" | "standardFontDataUrl" | "wasmUrl";
  filename: string;
}

/** Read a PDF file; see `inspectPdf` in the package's entry. */
export async function inspectPdf(
  file: Blob,
  { onProgress = () => {} }: InspectOptions = {},
): Promise<PdfFacts> {
  const bytes = await file.arrayBuffer();
  const contentHash = await sha256(bytes);

  // Character maps that didn't load leave text out, which would pass for a scan.
  let missingMap: unknown = null;
  class EngineFiles {
    async fetch(request: AssetRequest): Promise<Uint8Array> {
      try {
        const response = await fetch(assetUrl(request));
        if (!response.ok) throw new Error(`${request.filename}: ${response.status}`);
        return new Uint8Array(await response.arrayBuffer());
      } catch (error) {
        if (request.kind === "cMapUrl") missingMap = error;
        throw error;
      }
    }
  }

  const worker = PDFWorker.create({ verbosity: VerbosityLevel.ERRORS });
  try {
    await worker.promise;
    // pdf.js falls back to parsing on the page's own thread; Margin doesn't.
    if (!(worker.port instanceof Worker)) throw new Error("The PDF worker didn't start");

    const task = getDocument({
      data: new Uint8Array(bytes),
      worker,
      verbosity: VerbosityLevel.ERRORS,
      enableXfa: false,
      BinaryDataFactory: EngineFiles,
      useWorkerFetch: false,
    });
    try {
      const pdf = await task.promise;
      const pagesWithText = await countPagesWithText({ pdf, onProgress });
      if (missingMap) throw new EngineFileMissing({ cause: missingMap });
      if (pagesWithText * 2 < pdf.numPages) throw new PdfRejection("scanned");
      return {
        ...(await readMetadata(pdf)),
        chapters: await readOutline(pdf),
        pageCount: pdf.numPages,
        contentHash,
        cover: await drawCover(pdf).catch(() => null),
      };
    } catch (error) {
      if (error instanceof PdfRejection || error instanceof EngineFileMissing) throw error;
      throw new PdfRejection(error instanceof PasswordException ? "locked" : "damaged", {
        cause: error,
      });
    } finally {
      await task.destroy().catch(() => {});
    }
  } finally {
    worker.destroy();
  }
}

/** A file of pdf.js's own didn't load: nothing is wrong with the PDF. */
class EngineFileMissing extends Error {
  constructor(options: ErrorOptions) {
    super("A PDF engine file didn't load", options);
    this.name = "EngineFileMissing";
  }
}

async function countPagesWithText({
  pdf,
  onProgress,
}: {
  pdf: PDFDocumentProxy;
  onProgress: (fraction: number) => void;
}): Promise<number> {
  let count = 0;
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    const { items } = await page.getTextContent();
    if (items.some((item) => "str" in item && item.str.trim() !== "")) count++;
    page.cleanup();
    onProgress(number / pdf.numPages);
  }
  return count;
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

/** A metadata value as one line of text, or null when there is none. */
function textOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.replace(/[\p{Cc}\s]+/gu, " ").trim() || null;
}

type OutlineItem = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>[number];

/** The outline, flattened; entries that point to no Page (a web link, a broken one) are left out. */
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

/** The first Page as a JPEG, as large as fits COVER. */
async function drawCover(pdf: PDFDocumentProxy): Promise<Blob | null> {
  const page = await pdf.getPage(1);
  const size = page.getViewport({ scale: 1 });
  const scale = Math.min(COVER.width / size.width, COVER.height / size.height);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  await page.render({ canvas, viewport }).promise;
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
}

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
