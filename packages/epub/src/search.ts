/**
 * Search in book: the Book's text, read once into paragraphs folded for
 * matching, then searched for each query. A match ignores case and accents,
 * collapses whitespace, and crosses inline formatting and line breaks within a
 * paragraph, but never one paragraph's end into the next.
 */
import { EPUB } from "foliate-js/epub.js";
import { fromRange, joinIndir } from "foliate-js/epubcfi.js";
import { BlobReader, ZipReader } from "foliate-js/vendor/zip.js";
import { EpubRejection } from "./inspect";
import { isRangeCfi, type RangeCfi } from "./positions";
import { zipLoader } from "./zip";

/** Shortest query searched, in characters once folded and trimmed. */
export const SEARCH_MIN_LENGTH = 2;

/** Most hits a search returns. */
export const SEARCH_LIMIT = 200;

/** About how many characters of context a hit shows either side of its match. */
const CONTEXT_LENGTH = 48;

/** One place a query was found, in the Book's text. */
export interface TextHit {
  cfi: RangeCfi;
  /** The paragraph's text just before the match, cut at a word ("…" where cut). */
  before: string;
  /** The matched text as the Book has it (case, accents, whitespace collapsed). */
  match: string;
  /** The paragraph's text just after the match, cut at a word ("…" where cut). */
  after: string;
}

/** What a search found: at most SEARCH_LIMIT hits in reading order, and whether there were more. */
export interface TextHits {
  hits: TextHit[];
  capped: boolean;
}

/** A Book's text, ready to search as often as needed. */
export interface SearchableText {
  find(query: string): TextHits;
}

/**
 * One paragraph of a section, as shown (`shown`: whitespace collapsed,
 * invisible characters dropped) and folded for matching (`folded`). Each shown
 * character comes from one place in a text node; each folded character from
 * one shown character.
 */
interface Paragraph {
  sectionCfi: string;
  nodes: Text[];
  shown: string;
  /** Per shown character: where it starts in `shown`, then one past the last (length + 1). */
  shownAt: number[];
  /** Per shown character: the index in `nodes` it comes from, and its offsets there. */
  node: number[];
  start: number[];
  end: number[];
  folded: string;
  /** Per folded UTF-16 unit: the shown character it comes from. */
  origin: number[];
}

/** Text inside these elements is never shown (as for Pages, ADR-0002). */
const UNSHOWN = new Set(["script", "style", "noscript", "template", "head"]);

/**
 * Elements laid out inline: a phrase runs on through them. Any other element
 * starts a paragraph of its own, as a browser's default styles lay it out.
 */
const INLINE = new Set([
  "a",
  "abbr",
  "acronym",
  "b",
  "bdi",
  "bdo",
  "big",
  "br",
  "cite",
  "code",
  "data",
  "del",
  "dfn",
  "em",
  "font",
  "i",
  "img",
  "ins",
  "kbd",
  "label",
  "mark",
  "q",
  "rb",
  "rp",
  "rt",
  "ruby",
  "s",
  "samp",
  "small",
  "span",
  "strike",
  "strong",
  "sub",
  "sup",
  "time",
  "tt",
  "u",
  "var",
  "wbr",
]);

const WHITESPACE = /\s/;
/** Invisible characters (soft hyphens, zero-width spaces and joiners): never shown, never matched. */
const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff]/;
const MARKS = /\p{M}/gu;

/**
 * How a character is compared: compatibility forms unpacked (ligatures,
 * full-width letters), accents dropped, lower case, and curly quotes straight.
 */
function fold(char: string): string {
  return char
    .normalize("NFKD")
    .replace(MARKS, "")
    .toLowerCase()
    .replace(/[\u2018\u2019\u201b\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201f\u2033]/g, '"');
}

/** A query as it is matched: folded, whitespace collapsed to single spaces, trimmed. */
function foldQuery(query: string): string {
  let folded = "";
  for (const char of query) {
    if (INVISIBLE.test(char)) continue;
    folded += WHITESPACE.test(char) ? " " : fold(char);
  }
  return folded.replace(/ +/g, " ").trim();
}

/** Collects a section's text nodes into Paragraphs. */
class ParagraphBuilder {
  readonly paragraphs: Paragraph[] = [];
  #current: Paragraph | null = null;
  #block: Element | null = null;
  #pendingSpace: { node: number; offset: number } | null = null;

  constructor(private readonly sectionCfi: string) {}

  /** Add a text node, in document order, inside its nearest block element. */
  add({ node, block }: { node: Text; block: Element | null }) {
    if (block !== this.#block) this.end();
    this.#block = block;
    const text = node.data;
    for (let offset = 0; offset < text.length;) {
      const point = text.codePointAt(offset) ?? 0;
      const char = String.fromCodePoint(point);
      const next = offset + char.length;
      if (INVISIBLE.test(char)) {
        offset = next;
        continue;
      }
      if (WHITESPACE.test(char)) {
        // A run of whitespace shows as one space, once a visible character follows it.
        if (this.#current && !this.#pendingSpace) {
          this.#pendingSpace = { node: this.#nodeIndex(node), offset };
        }
        offset = next;
        continue;
      }
      const paragraph = this.#paragraph();
      const index = this.#nodeIndex(node);
      if (this.#pendingSpace) {
        const { node: spaceNode, offset: spaceOffset } = this.#pendingSpace;
        this.#push({ paragraph, shown: " ", folded: " ", node: spaceNode, start: spaceOffset });
        this.#pendingSpace = null;
      }
      this.#push({ paragraph, shown: char, folded: fold(char), node: index, start: offset });
      offset = next;
    }
  }

  /** A line break: whitespace within the paragraph. */
  addBreak({ block }: { block: Element | null }) {
    if (block !== this.#block) this.end();
    this.#block = block;
    const paragraph = this.#current;
    const last = paragraph?.nodes.at(-1);
    if (!paragraph || !last || this.#pendingSpace) return;
    this.#pendingSpace = { node: paragraph.nodes.length - 1, offset: last.length };
  }

  /** Close the paragraph being built. */
  end() {
    if (this.#current) {
      this.#current.shownAt.push(this.#current.shown.length);
      this.paragraphs.push(this.#current);
    }
    this.#current = null;
    this.#pendingSpace = null;
  }

  #paragraph(): Paragraph {
    this.#current ??= {
      sectionCfi: this.sectionCfi,
      nodes: [],
      shown: "",
      shownAt: [],
      node: [],
      start: [],
      end: [],
      folded: "",
      origin: [],
    };
    return this.#current;
  }

  #nodeIndex(node: Text): number {
    const paragraph = this.#paragraph();
    if (paragraph.nodes.at(-1) !== node) paragraph.nodes.push(node);
    return paragraph.nodes.length - 1;
  }

  #push({
    paragraph,
    shown,
    folded,
    node,
    start,
  }: {
    paragraph: Paragraph;
    shown: string;
    folded: string;
    node: number;
    start: number;
  }) {
    const index = paragraph.node.length;
    paragraph.shownAt.push(paragraph.shown.length);
    paragraph.shown += shown;
    paragraph.node.push(node);
    paragraph.start.push(start);
    // A space stands for its whole run, but its place is its first character.
    paragraph.end.push(start + (shown === " " ? 1 : shown.length));
    paragraph.folded += folded;
    for (let unit = 0; unit < folded.length; unit++) paragraph.origin.push(index);
  }
}

function isText(node: Node): node is Text {
  return node.nodeType === Node.TEXT_NODE;
}

function isElement(node: Node): node is Element {
  return node.nodeType === Node.ELEMENT_NODE;
}

/** The nearest element around a node that is not laid out inline. */
function blockOf(node: Node): Element | null {
  for (let element = node.parentElement; element; element = element.parentElement) {
    if (!INLINE.has(element.localName)) return element;
  }
  return null;
}

function isShown(node: Node): boolean {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (UNSHOWN.has(parent.localName)) return false;
  }
  return true;
}

/** A section's text, in paragraphs. */
function paragraphsOf({ doc, sectionCfi }: { doc: Document; sectionCfi: string }): Paragraph[] {
  const root = doc.body ?? doc.documentElement;
  if (!root) return [];
  const builder = new ParagraphBuilder(sectionCfi);
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!isShown(node)) continue;
    if (isText(node)) builder.add({ node, block: blockOf(node) });
    else if (isElement(node) && node.localName === "br") builder.addBreak({ block: blockOf(node) });
  }
  builder.end();
  return builder.paragraphs;
}

/** Context before a match: at most about CONTEXT_LENGTH characters, starting at a word. */
function contextBefore(text: string): string {
  if (text.length <= CONTEXT_LENGTH) return text;
  const tail = text.slice(-CONTEXT_LENGTH);
  const space = tail.indexOf(" ");
  return `…${space >= 0 ? tail.slice(space + 1) : tail}`;
}

/** Context after a match: at most about CONTEXT_LENGTH characters, ending at a word. */
function contextAfter(text: string): string {
  if (text.length <= CONTEXT_LENGTH) return text;
  const head = text.slice(0, CONTEXT_LENGTH);
  const space = head.lastIndexOf(" ");
  return `${space > 0 ? head.slice(0, space) : head}…`;
}

/** A hit for the folded characters from `from` to just before `to` in a paragraph. */
function hitIn({
  paragraph,
  from,
  to,
}: {
  paragraph: Paragraph;
  from: number;
  to: number;
}): TextHit | null {
  const first = paragraph.origin[from];
  const last = paragraph.origin[to - 1];
  if (first === undefined || last === undefined) return null;
  const startNode = paragraph.nodes[paragraph.node[first] ?? -1];
  const endNode = paragraph.nodes[paragraph.node[last] ?? -1];
  const startOffset = paragraph.start[first];
  const endOffset = paragraph.end[last];
  const shownFrom = paragraph.shownAt[first];
  const shownTo = paragraph.shownAt[last + 1];
  if (
    !startNode ||
    !endNode ||
    startOffset === undefined ||
    endOffset === undefined ||
    shownFrom === undefined ||
    shownTo === undefined
  ) {
    return null;
  }
  const range = startNode.ownerDocument.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  const cfi = joinIndir(paragraph.sectionCfi, fromRange(range));
  if (!isRangeCfi(cfi)) return null;
  return {
    cfi,
    before: contextBefore(paragraph.shown.slice(0, shownFrom)),
    match: paragraph.shown.slice(shownFrom, shownTo),
    after: contextAfter(paragraph.shown.slice(shownTo)),
  };
}

/** Search paragraphs for a query, in their order. */
function findIn({ paragraphs, query }: { paragraphs: readonly Paragraph[]; query: string }) {
  const folded = foldQuery(query);
  const hits: TextHit[] = [];
  if (folded.length < SEARCH_MIN_LENGTH) return { hits, capped: false };
  for (const paragraph of paragraphs) {
    for (
      let at = paragraph.folded.indexOf(folded);
      at >= 0;
      at = paragraph.folded.indexOf(folded, at + folded.length)
    ) {
      const hit = hitIn({ paragraph, from: at, to: at + folded.length });
      if (!hit) continue;
      if (hits.length === SEARCH_LIMIT) return { hits, capped: true };
      hits.push(hit);
    }
  }
  return { hits, capped: false };
}

/**
 * Read a Book's text to search it. The text stays in memory, so searching
 * again costs no reading. Throws an EpubRejection when the file can't be read.
 */
export async function readSearchableText(file: Blob): Promise<SearchableText> {
  const zip = new ZipReader(new BlobReader(file));
  let book: EPUB | undefined;
  const paragraphs: Paragraph[] = [];
  try {
    book = await new EPUB(await zipLoader(zip)).init();
    for (const section of book.sections) {
      let doc: Document;
      try {
        doc = await section.createDocument();
      } catch {
        // A section that isn't a readable document holds no text to find.
        continue;
      }
      paragraphs.push(...paragraphsOf({ doc, sectionCfi: section.cfi }));
    }
  } catch (error) {
    throw new EpubRejection("damaged", { cause: error });
  } finally {
    book?.destroy();
    await zip.close().catch(() => {});
  }
  return { find: (query) => findIn({ paragraphs, query }) };
}
