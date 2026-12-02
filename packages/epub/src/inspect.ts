import {
  EPUB,
  type Contributor,
  type EpubLoader,
  type LanguageMap,
  type TocItem,
} from "foliate-js/epub.js";
import { BlobReader, ZipReader } from "foliate-js/vendor/zip.js";
import { joinIndir } from "foliate-js/epubcfi.js";
import { countBefore, firstCharacterCfi, PositionCounter } from "./positions";
import { hasZipMagic, zipLoader } from "./zip";

/** One entry in a Book's table of contents, in reading order. */
export interface Chapter {
  title: string;
  /** Nesting level in the table of contents; 0 is top level. */
  depth: number;
  /** The Page the chapter starts on (1-based). */
  page: number;
  /** CFI of the chapter's first character: where the reader opens it. */
  start: string;
}

/** What Margin learns about a Book by reading its EPUB file. */
export interface BookFacts {
  title: string | null;
  author: string | null;
  language: string | null;
  chapters: Chapter[];
  pageCount: number;
  /** CFI of each Page's first character; positions[0] is Page 1 (ADR-0002). */
  positions: string[];
  /** SHA-256 of the file bytes, lowercase hex. */
  contentHash: string;
  cover: Blob | null;
}

/**
 * Why a file can't become a Book: it isn't an EPUB, it can't be read, it is
 * locked with DRM, or it is a fixed-layout EPUB (Margin reads reflowable ones).
 */
export type EpubRejectionCode = "not-epub" | "damaged" | "drm" | "fixed-layout";

export interface InspectOptions {
  /** Called as the chapters are read, with the share read so far, from 0 to 1. */
  onProgress?: (fraction: number) => void;
}

export class EpubRejection extends Error {
  constructor(
    readonly code: EpubRejectionCode,
    options?: ErrorOptions,
  ) {
    super(`EPUB rejected: ${code}`, options);
    this.name = "EpubRejection";
  }
}

/** Read an EPUB file: its metadata, contents, Pages, cover and content hash. */
export async function inspectEpub(
  file: Blob,
  { onProgress = () => {} }: InspectOptions = {},
): Promise<BookFacts> {
  const bytes = await file.arrayBuffer();
  if (!hasZipMagic(bytes)) throw new EpubRejection("not-epub");

  const zip = new ZipReader(new BlobReader(file));
  let book: EPUB | undefined;
  try {
    const loader = await zipLoader(zip);
    // Every EPUB names its package document here; other zip files don't.
    if (!loader.getSize(CONTAINER)) throw new EpubRejection("not-epub");
    if (isLocked(await loader.loadText(ENCRYPTION))) throw new EpubRejection("drm");
    book = await new EPUB(loader).init();
    if (book.rendition.layout === "pre-paginated") throw new EpubRejection("fixed-layout");
    const language = firstLanguage(book.metadata.language);
    const { chapters, positions, pageCount } = await readText({ book, onProgress });
    return {
      title: formatLanguageMap(book.metadata.title, language),
      author: formatContributors(book.metadata.author, language),
      language,
      chapters,
      pageCount,
      positions,
      contentHash: await sha256(bytes),
      cover: await readCover(book, loader),
    };
  } catch (error) {
    if (error instanceof EpubRejection) throw error;
    throw new EpubRejection("damaged", { cause: error });
  } finally {
    book?.destroy();
    await zip.close().catch(() => {});
  }
}

interface ChapterTarget {
  title: string;
  depth: number;
  anchor: (doc: Document) => Element | number | null;
}

const CONTAINER = "META-INF/container.xml";
const ENCRYPTION = "META-INF/encryption.xml";
const XML_ENCRYPTION_NS = "http://www.w3.org/2001/04/xmlenc#";

/**
 * Font obfuscation (EPUB OCF, and Adobe's older scheme) only scrambles embedded
 * fonts against copying; anyone can undo it, so it isn't DRM.
 */
const FONT_OBFUSCATION = new Set([
  "http://www.idpf.org/2008/embedding",
  "http://ns.adobe.com/pdf/enc#RC",
]);

/** Whether META-INF/encryption.xml locks any of the Book's content away behind a key. */
function isLocked(encryption: string | null | undefined): boolean {
  if (!encryption) return false;
  const doc = new DOMParser().parseFromString(encryption, "application/xml");
  // An unreadable encryption file can't vouch that nothing is locked.
  if (doc.getElementsByTagName("parsererror").length > 0) return true;
  const methods = doc.getElementsByTagNameNS(XML_ENCRYPTION_NS, "EncryptedData");
  return Array.from(methods).some((data) => {
    const method = data.getElementsByTagNameNS(XML_ENCRYPTION_NS, "EncryptionMethod")[0];
    return !FONT_OBFUSCATION.has(method?.getAttribute("Algorithm") ?? "");
  });
}

async function readText({
  book,
  onProgress,
}: {
  book: EPUB;
  onProgress: (fraction: number) => void;
}) {
  const targets = new Map<number, ChapterTarget[]>();
  const ordered: ChapterTarget[] = [];
  for (const { item, depth } of flattenToc(book.toc ?? [])) {
    const resolved = item.href ? book.resolveHref(item.href) : null;
    if (!resolved || resolved.index < 0) continue;
    const target = { title: item.label?.trim() ?? "", depth, anchor: resolved.anchor };
    ordered.push(target);
    targets.set(resolved.index, [...(targets.get(resolved.index) ?? []), target]);
  }

  const counter = new PositionCounter();
  const startCounts = new Map<ChapterTarget, number>();
  const startCfis = new Map<ChapterTarget, string>();
  for (const [index, section] of book.sections.entries()) {
    const sectionStart = counter.count;
    const doc = await loadDocument(() => section.createDocument());
    const starts = doc ? counter.countSection(doc, section.cfi) : new Map<Node, number>();
    for (const target of targets.get(index) ?? []) {
      const anchor = doc ? target.anchor(doc) : null;
      const element = anchor instanceof Element ? anchor : (doc?.body ?? doc?.documentElement);
      startCounts.set(
        target,
        anchor instanceof Element
          ? countBefore({ element: anchor, starts, sectionEnd: counter.count })
          : sectionStart,
      );
      // A section with no text opens at its own start.
      startCfis.set(
        target,
        (element && firstCharacterCfi({ element, starts, sectionCfi: section.cfi })) ??
          joinIndir(section.cfi),
      );
    }
    onProgress((index + 1) / book.sections.length);
  }

  const positions = counter.positions;
  // A Book with no text still has one Page, starting where the Book does.
  if (positions.length === 0 && book.sections[0]) positions.push(book.sections[0].cfi);

  const chapters = ordered.map((target) => ({
    title: target.title,
    depth: target.depth,
    page: counter.pageAt(startCounts.get(target) ?? 0),
    start: startCfis.get(target) ?? positions[0] ?? "",
  }));
  return { chapters, positions, pageCount: counter.pageCount };
}

/** A section that isn't a readable document contributes no text. */
async function loadDocument(create: () => Promise<Document>): Promise<Document | null> {
  try {
    return await create();
  } catch {
    return null;
  }
}

function* flattenToc(items: TocItem[], depth = 0): Generator<{ item: TocItem; depth: number }> {
  for (const item of items) {
    yield { item, depth };
    if (item.subitems) yield* flattenToc(item.subitems, depth + 1);
  }
}

async function readCover(book: EPUB, loader: EpubLoader): Promise<Blob | null> {
  const cover = book.resources.cover;
  if (!cover?.href || !cover.mediaType.startsWith("image/")) return null;
  const blob = await loader.loadBlob(cover.href, cover.mediaType);
  return blob && blob.size > 0 ? blob : null;
}

function firstLanguage(language: string | string[] | undefined): string | null {
  const first = Array.isArray(language) ? language[0] : language;
  return first?.trim() || null;
}

function formatLanguageMap(value: LanguageMap | undefined, language: string | null): string | null {
  if (!value) return null;
  if (typeof value === "string") return value.trim() || null;
  const text = (language && value[language]) ?? Object.values(value)[0];
  return text?.trim() || null;
}

function formatContributors(
  value: Contributor | Contributor[] | undefined,
  language: string | null,
): string | null {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  const names = list
    .map((contributor) => formatLanguageMap(contributorName(contributor), language))
    .filter((name): name is string => !!name);
  // A plain separator, not a locale's list format: the stored name is the same on every Device.
  return names.length ? names.join(", ") : null;
}

function contributorName(contributor: Contributor): LanguageMap | undefined {
  if (typeof contributor === "string") return contributor;
  // A language map has language tags for keys; a full contributor has a name.
  if ("name" in contributor) return contributor.name;
  return isLanguageMap(contributor) ? contributor : undefined;
}

function isLanguageMap(value: unknown): value is LanguageMap {
  if (typeof value === "string") return true;
  if (typeof value !== "object" || value === null) return false;
  return Object.values(value).every((text) => typeof text === "string");
}

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
