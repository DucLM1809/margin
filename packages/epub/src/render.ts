import { EPUB } from "foliate-js/epub.js";
import { fromRange, joinIndir } from "foliate-js/epubcfi.js";
import "foliate-js/paginator.js";
import type { Paginator } from "foliate-js/paginator.js";
import { BlobReader, ZipReader } from "foliate-js/vendor/zip.js";
import { EpubRejection } from "./inspect";
import { zipLoader } from "./zip";

/** The reader shows a Spread when its area is at least this wide (px), else one Screen. */
export const SPREAD_MIN_WIDTH = 1024;

/**
 * Book content may load nothing from the network and run no script: only the
 * Book's own resources, which arrive as blob URLs. Inline styles stay allowed
 * because books (and the reader's injected Reading settings) rely on them.
 */
export const BOOK_CONTENT_POLICY = [
  "default-src 'none'",
  "img-src blob: data:",
  "media-src blob: data:",
  "font-src blob: data:",
  "style-src blob: data: 'unsafe-inline'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

/** A Book laid out in Screens inside a container element. */
export interface BookView {
  /** Turn to the next Screen. */
  next(): Promise<void>;
  /** Turn to the previous Screen. */
  prev(): Promise<void>;
  /** Remove the Book from the container and free what it holds. */
  destroy(): void;
}

export interface ShowBookOptions {
  /** The EPUB file. */
  file: Blob;
  /** Element the Book fills; its width decides between one Screen and a Spread. */
  container: HTMLElement;
  /** Called with the CFI of the first visible character each time the Screen changes. */
  onRelocate: (cfi: string) => void;
}

// Reading settings defaults until they become the user's choice. Colours match
// the design tokens (--ink).
const READING_CSS = `
  html {
    color: #1a1714;
    font-family: "Literata", Georgia, serif;
    font-size: 18px;
    line-height: 1.6;
    hanging-punctuation: allow-end last;
    -webkit-text-size-adjust: none;
    text-size-adjust: none;
  }
  p, li, blockquote, dd {
    line-height: inherit;
  }
`;

/** Space above and below the text, kept free for the reader's chrome (px). */
const BLOCK_MARGIN = 64;

/**
 * Show a Book in a sandboxed iframe (no scripts, a strict content policy) laid
 * out in Screens, starting at its first Screen. Throws an EpubRejection when the
 * file can't be shown.
 */
export async function showBook({
  file,
  container,
  onRelocate,
}: ShowBookOptions): Promise<BookView> {
  const zip = new ZipReader(new BlobReader(file));
  let book: EPUB | undefined;
  const paginator = document.createElement("foliate-paginator");
  const resize = new ResizeObserver(() => fitColumns(paginator, container));

  const destroy = () => {
    resize.disconnect();
    paginator.removeEventListener("relocate", relocate);
    if (paginator.isConnected) {
      paginator.destroy();
      paginator.remove();
    }
    book?.destroy();
    void zip.close().catch(() => {});
  };

  function relocate(event: Event) {
    const detail: unknown = event instanceof CustomEvent ? event.detail : null;
    const section = isRelocation(detail) ? book?.sections[detail.index] : undefined;
    if (!section || !isRelocation(detail)) return;
    const start = detail.range.cloneRange();
    start.collapse(true);
    onRelocate(joinIndir(section.cfi, fromRange(start)));
  }

  try {
    book = await new EPUB(await zipLoader(zip)).init();
    book.transformTarget.addEventListener("data", lockDownContent);

    paginator.setAttribute("margin", `${BLOCK_MARGIN}px`);
    fitColumns(paginator, container);
    paginator.addEventListener("relocate", relocate);
    container.append(paginator);
    paginator.open(book);
    paginator.setStyles([READING_CSS, ""]);
    resize.observe(container);

    const first = book.sections.findIndex((section) => section.linear !== "no");
    await paginator.goTo({ index: Math.max(0, first) });
  } catch (error) {
    destroy();
    if (error instanceof EpubRejection) throw error;
    throw new EpubRejection("damaged", { cause: error });
  }

  // foliate-js ignores turns while one is under way; queue one instead, so a
  // quick second tap or key press isn't lost, but holding a key can't pile up turns.
  let turns = Promise.resolve();
  let waiting = 0;
  const turn = (go: () => Promise<void>) => {
    if (waiting >= 2) return turns;
    waiting++;
    turns = turns.then(go).finally(() => waiting--);
    return turns;
  };

  return {
    next: () => turn(() => paginator.next()),
    prev: () => turn(() => paginator.prev()),
    destroy,
  };
}

/** One Screen below SPREAD_MIN_WIDTH, a Spread of two at or above it. */
function fitColumns(paginator: Paginator, container: HTMLElement) {
  const columns = container.clientWidth >= SPREAD_MIN_WIDTH ? "2" : "1";
  if (paginator.getAttribute("max-column-count") !== columns) {
    paginator.setAttribute("max-column-count", columns);
  }
}

interface Relocation {
  index: number;
  range: Range;
}

function isRelocation(detail: unknown): detail is Relocation {
  if (typeof detail !== "object" || detail === null) return false;
  if (!("index" in detail) || typeof detail.index !== "number") return false;
  if (!("range" in detail) || typeof detail.range !== "object" || detail.range === null)
    return false;
  // The Range belongs to the iframe's window, so `instanceof Range` would fail.
  return "cloneRange" in detail.range && "startContainer" in detail.range;
}

const DOCUMENT_TYPES = new Set(["application/xhtml+xml", "text/html"]);
const XHTML_NS = "http://www.w3.org/1999/xhtml";

/** foliate-js hands each resource to this listener before turning it into a blob URL. */
function lockDownContent(event: Event) {
  const detail: unknown = event instanceof CustomEvent ? event.detail : null;
  if (!isTransformable(detail) || !DOCUMENT_TYPES.has(detail.type)) return;
  const type = detail.type === "text/html" ? "text/html" : "application/xhtml+xml";
  detail.data = Promise.resolve(detail.data).then((markup) =>
    typeof markup === "string" ? withContentPolicy({ markup, type }) : markup,
  );
}

interface Transformable {
  type: string;
  data: unknown;
}

function isTransformable(detail: unknown): detail is Transformable {
  return (
    typeof detail === "object" &&
    detail !== null &&
    "type" in detail &&
    typeof detail.type === "string" &&
    "data" in detail
  );
}

/**
 * A section's markup with BOOK_CONTENT_POLICY as the first thing in its head.
 * A section with no head gets one: that shifts its body's CFI step, so Pages
 * there can be off, but content must never load unchecked (fail closed).
 */
function withContentPolicy({
  markup,
  type,
}: {
  markup: string;
  type: "application/xhtml+xml" | "text/html";
}): string {
  const doc = new DOMParser().parseFromString(markup, type);
  const root = doc.documentElement;
  let head = doc.head ?? root.querySelector("head");
  if (!head) {
    head = doc.createElementNS(XHTML_NS, "head");
    root.prepend(head);
  }
  const meta = doc.createElementNS(XHTML_NS, "meta");
  meta.setAttribute("http-equiv", "Content-Security-Policy");
  meta.setAttribute("content", BOOK_CONTENT_POLICY);
  head.prepend(meta);
  return new XMLSerializer().serializeToString(doc);
}
