/**
 * Search in book: the Book's text, read once into paragraphs folded for
 * matching, then searched for each query. A match ignores case and accents,
 * collapses whitespace, and crosses inline formatting and line breaks within a
 * paragraph, but never one paragraph's end into the next.
 */
import { EPUB, type EpubLoader, type Section } from "foliate-js/epub.js";
import { fromRange, joinIndir } from "foliate-js/epubcfi.js";
import { BlobReader, ZipReader } from "foliate-js/vendor/zip.js";
import { EpubRejection } from "./inspect";
import { INVISIBLE, isCounted, isRangeCfi, WHITESPACE, type RangeCfi } from "./positions";
import { headOf, isInvalidXhtml } from "./section";
import { zipLoader } from "./zip";

/** Shortest query searched, in characters once folded and trimmed. */
const SEARCH_MIN_LENGTH = 2;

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

/** One character of a paragraph as shown, and the text in its node it comes from. */
interface ShownChar {
  /** Where it is in the paragraph's shown text: from `textFrom` to just before `textTo`. */
  textFrom: number;
  textTo: number;
  node: Text;
  /** Where it is in its node. A run of whitespace shown as one space is placed at its first character. */
  nodeStart: number;
  nodeEnd: number;
}

/**
 * One paragraph of a section, as shown (`text`: whitespace collapsed,
 * invisible characters dropped) and folded for matching (`folded`).
 */
interface Paragraph {
  sectionCfi: string;
  text: string;
  chars: ShownChar[];
  folded: string;
  /** Per folded UTF-16 unit: the index in `chars` of the shown character it comes from. */
  charOf: number[];
}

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

/** Whether a query is long enough to search: at least SEARCH_MIN_LENGTH characters once folded and trimmed. */
export function isSearchable(query: string): boolean {
  return foldQuery(query).length >= SEARCH_MIN_LENGTH;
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
  // A run of whitespace, shown as one space once a visible character follows it.
  #pendingSpace: { node: Text; nodeStart: number; nodeEnd: number } | null = null;

  constructor(private readonly sectionCfi: string) {}

  /** Add a text node, in document order, inside its nearest block element. */
  add({ node, block }: { node: Text; block: Element | null }) {
    this.#enter(block);
    const text = node.data;
    for (let offset = 0; offset < text.length;) {
      const char = String.fromCodePoint(text.codePointAt(offset) ?? 0);
      const next = offset + char.length;
      if (WHITESPACE.test(char)) {
        if (this.#current && !this.#pendingSpace) {
          this.#pendingSpace = { node, nodeStart: offset, nodeEnd: next };
        }
      } else if (!INVISIBLE.test(char)) {
        this.#show({ shown: char, node, nodeStart: offset, nodeEnd: next });
      }
      offset = next;
    }
  }

  /** A line break: whitespace within the paragraph, placed just after the text before it. */
  addBreak({ block }: { block: Element | null }) {
    this.#enter(block);
    const last = this.#current?.chars.at(-1);
    if (!last || this.#pendingSpace) return;
    this.#pendingSpace = { node: last.node, nodeStart: last.nodeEnd, nodeEnd: last.nodeEnd };
  }

  /** Close the paragraph being built. */
  end() {
    if (this.#current) this.paragraphs.push(this.#current);
    this.#current = null;
    this.#pendingSpace = null;
  }

  /** Text from here on is inside `block`: a different one starts a paragraph. */
  #enter(block: Element | null) {
    if (block !== this.#block) this.end();
    this.#block = block;
  }

  /** Show a visible character, after the space a pending run of whitespace shows as. */
  #show(char: { shown: string; node: Text; nodeStart: number; nodeEnd: number }) {
    const space = this.#pendingSpace;
    this.#pendingSpace = null;
    if (space) this.#show({ shown: " ", ...space });
    this.#current ??= { sectionCfi: this.sectionCfi, text: "", chars: [], folded: "", charOf: [] };
    const paragraph = this.#current;
    const { shown, node, nodeStart, nodeEnd } = char;
    const index = paragraph.chars.length;
    const textFrom = paragraph.text.length;
    paragraph.text += shown;
    paragraph.chars.push({ textFrom, textTo: paragraph.text.length, node, nodeStart, nodeEnd });
    const folded = shown === " " ? " " : fold(shown);
    paragraph.folded += folded;
    for (let unit = 0; unit < folded.length; unit++) paragraph.charOf.push(index);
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

/** A section's text, in paragraphs. */
function paragraphsOf({ doc, sectionCfi }: { doc: Document; sectionCfi: string }): Paragraph[] {
  const root = doc.body ?? doc.documentElement;
  if (!root) return [];
  const builder = new ParagraphBuilder(sectionCfi);
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!isCounted(node)) continue;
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
  const first = paragraph.chars[paragraph.charOf[from] ?? -1];
  const last = paragraph.chars[paragraph.charOf[to - 1] ?? -1];
  if (!first || !last) return null;
  const range = first.node.ownerDocument.createRange();
  range.setStart(first.node, first.nodeStart);
  range.setEnd(last.node, last.nodeEnd);
  const cfi = joinIndir(paragraph.sectionCfi, fromRange(range));
  if (!isRangeCfi(cfi)) return null;
  return {
    cfi,
    before: contextBefore(paragraph.text.slice(0, first.textFrom)),
    match: paragraph.text.slice(first.textFrom, last.textTo),
    after: contextAfter(paragraph.text.slice(last.textTo)),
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
 * A section's document with the structure the reader shows it in, so CFIs
 * taken from it resolve there: foliate-js shows a section that isn't valid
 * XHTML as HTML, and the reader gives every section a head (see `headOf`).
 * Null for a section that can't be read.
 */
async function shownDocument({
  section,
  loader,
}: {
  section: Section;
  loader: EpubLoader;
}): Promise<Document | null> {
  try {
    let doc = await section.createDocument();
    if (isInvalidXhtml(doc)) {
      const markup = await loader.loadText(section.id);
      if (!markup) return null;
      doc = new DOMParser().parseFromString(markup, "text/html");
    }
    headOf(doc);
    return doc;
  } catch {
    return null;
  }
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
    const loader = await zipLoader(zip);
    book = await new EPUB(loader).init();
    for (const section of book.sections) {
      // A section that can't be read holds no text to find.
      const doc = await shownDocument({ section, loader });
      if (doc) paragraphs.push(...paragraphsOf({ doc, sectionCfi: section.cfi }));
    }
  } catch (error) {
    throw new EpubRejection("damaged", { cause: error });
  } finally {
    book?.destroy();
    await zip.close().catch(() => {});
  }
  return { find: (query) => findIn({ paragraphs, query }) };
}
