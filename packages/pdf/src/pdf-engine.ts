// Embedded scripts never run: only pdf.js's `pdf.sandbox` module runs them, and it is never loaded (ADR-0010).
import {
  getDocument,
  PasswordException,
  PDFWorker,
  VerbosityLevel,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import type { InspectOptions, PdfRejectionCode } from "./index";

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
  | { status: "rejected"; code: PdfRejectionCode; cause?: unknown };

const COVER = { width: 640, height: 960 };

/** How long the worker may go without finishing a step before it is taken for dead. */
const STALLED_AFTER = 60_000;

// Apart from `new Worker(...)`, or Vite would bundle the worker again as a script of the app's.
const WORKER_URL = new URL("../node_modules/pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url);

interface AssetRequest {
  kind: "cMapUrl" | "standardFontDataUrl" | "wasmUrl";
  filename: string;
}

/** Named one by one, so the script sandbox beside the decoders (`quickjs-eval`) never ships. */
function assetUrl({ kind, filename }: AssetRequest): URL {
  if (kind === "cMapUrl") {
    const name = filename.replace(/\.bcmap$/, "");
    // Vite lists the folder's files from this template.
    return new URL(`../node_modules/pdfjs-dist/cmaps/${name}.bcmap`, import.meta.url);
  }
  switch (filename) {
    // The only two fonts pdf.js doesn't take from the system.
    case "FoxitSymbol.pfb":
      return new URL("../node_modules/pdfjs-dist/standard_fonts/FoxitSymbol.pfb", import.meta.url);
    case "FoxitDingbats.pfb":
      return new URL(
        "../node_modules/pdfjs-dist/standard_fonts/FoxitDingbats.pfb",
        import.meta.url,
      );
    case "openjpeg.wasm":
      return new URL("../node_modules/pdfjs-dist/wasm/openjpeg.wasm", import.meta.url);
    case "jbig2.wasm":
      return new URL("../node_modules/pdfjs-dist/wasm/jbig2.wasm", import.meta.url);
    default:
      throw new Error(`No PDF engine file ${filename}`);
  }
}

/**
 * Read a PDF file in a worker of its own. Rejects when the worker doesn't
 * load, dies or stops answering, which says nothing about the PDF.
 */
export async function inspect(
  file: Blob,
  { onProgress = () => {} }: InspectOptions,
): Promise<PdfInspection> {
  const bytes = await file.arrayBuffer();
  const contentHash = await sha256(bytes);
  // Ours rather than pdf.js's, which after one failed load never starts another.
  const port = new Worker(WORKER_URL, { type: "module" });
  const watch = watchWorker(port);
  const worker = PDFWorker.create({ port, verbosity: VerbosityLevel.ERRORS });
  try {
    const reading = readPdf({
      bytes,
      contentHash,
      worker,
      onProgress: (fraction) => {
        watch.progressed();
        onProgress(fraction);
      },
    });
    return await Promise.race([reading, watch.failed]);
  } finally {
    watch.stop();
    worker.destroy();
    port.terminate();
  }
}

function watchWorker(port: Worker): {
  failed: Promise<never>;
  progressed: () => void;
  stop: () => void;
} {
  let reject: (error: Error) => void = () => {};
  const failed = new Promise<never>((_resolve, rejectFailed) => {
    reject = rejectFailed;
  });
  port.addEventListener("error", (event) => {
    reject(new Error(`The PDF worker failed: ${event.message}`));
  });
  const wait = () =>
    setTimeout(() => reject(new Error("The PDF worker stopped answering")), STALLED_AFTER);
  let timer = wait();
  return {
    failed,
    progressed() {
      clearTimeout(timer);
      timer = wait();
    },
    stop: () => clearTimeout(timer),
  };
}

async function readPdf({
  bytes,
  contentHash,
  worker,
  onProgress,
}: {
  bytes: ArrayBuffer;
  contentHash: string;
  worker: PDFWorker;
  onProgress: (fraction: number) => void;
}): Promise<PdfInspection> {
  const missing: AssetRequest["kind"][] = [];
  class EngineFiles {
    async fetch(request: AssetRequest): Promise<Uint8Array> {
      try {
        const response = await fetch(assetUrl(request));
        if (!response.ok) throw new Error(`${request.filename}: ${response.status}`);
        return new Uint8Array(await response.arrayBuffer());
      } catch (error) {
        missing.push(request.kind);
        throw error;
      }
    }
  }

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
  } finally {
    await task.destroy().catch(() => {});
  }
}

class EngineFileMissing extends Error {
  constructor() {
    super("A PDF engine file didn't load");
    this.name = "EngineFileMissing";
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
