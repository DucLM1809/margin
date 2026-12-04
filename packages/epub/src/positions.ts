import { compare, fromRange, joinIndir } from "foliate-js/epubcfi.js";

/** Characters of text per Page (ADR-0002). */
export const PAGE_LENGTH = 1024;

/** Text inside these elements is never shown, so it is not counted. */
const UNCOUNTED = new Set(["script", "style", "noscript", "template"]);

export const WHITESPACE = /\s/;

/** Invisible characters (zero-width spaces and joiners, soft hyphens): never counted. */
export const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff]/;

/**
 * Counts a Book's text, section by section in spine order, and records where
 * each Page starts.
 *
 * What counts as a character: every character of the text in each section's
 * body, except that invisible characters (zero-width spaces and joiners, soft
 * hyphens) count nothing, each run of whitespace counts once, whitespace-only text
 * nodes (markup indentation between elements) count nothing, and whitespace at
 * the start or end of a section counts nothing. The count is identical on every
 * Device and every run.
 */
export class PositionCounter {
  /** CFI of the first character of each Page; positions[0] is Page 1. */
  readonly positions: string[] = [];
  #count = 0;

  /** Characters counted so far: the index the next counted character gets. */
  get count(): number {
    return this.#count;
  }

  get pageCount(): number {
    return Math.max(1, Math.ceil(this.#count / PAGE_LENGTH));
  }

  /** The Page that the character at this index falls on. */
  pageAt(index: number): number {
    return Math.min(this.pageCount, Math.floor(index / PAGE_LENGTH) + 1);
  }

  /**
   * Count one section's text. Returns, for each text node, the count before
   * it, so callers can find where an element starts.
   */
  countSection(doc: Document, sectionCfi: string): Map<Node, number> {
    const starts = new Map<Node, number>();
    const root = doc.body ?? doc.documentElement;
    if (!root) return starts;

    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => (isCounted(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    // A space is counted only once a visible character follows it, so whitespace
    // at the start and end of a section never counts.
    let pendingSpace: { node: Node; offset: number } | null = null;
    let afterText = false;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue ?? "";
      starts.set(node, this.#count + (pendingSpace ? 1 : 0));
      if (!/\S/.test(text)) continue;
      for (let offset = 0; offset < text.length; offset++) {
        const char = text.charAt(offset);
        if (INVISIBLE.test(char)) continue;
        if (WHITESPACE.test(char)) {
          if (afterText) pendingSpace ??= { node, offset };
          continue;
        }
        if (pendingSpace) this.#countAt(doc, pendingSpace.node, pendingSpace.offset, sectionCfi);
        pendingSpace = null;
        afterText = true;
        this.#countAt(doc, node, offset, sectionCfi);
      }
    }
    return starts;
  }

  // eslint-disable-next-line @typescript-eslint/max-params -- hot path: runs once per character.
  #countAt(doc: Document, node: Node, offset: number, sectionCfi: string) {
    if (this.#count % PAGE_LENGTH === 0) this.positions.push(cfiAt(doc, node, offset, sectionCfi));
    this.#count++;
  }
}

/**
 * The Page holding the location a CFI points to, given the CFI of each Page's
 * first character. A location before the first counted character is on Page 1.
 */
export function pageContaining({ positions, cfi }: { positions: readonly string[]; cfi: string }) {
  // Binary search for the last Page that starts at or before the CFI.
  let low = 0;
  let high = positions.length - 1;
  let page = 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const start = positions[mid];
    if (start !== undefined && compare(start, cfi) <= 0) {
      page = mid + 1;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return page;
}

/** The count at which an element's text starts, given countSection's result. */
export function countBefore({
  element,
  starts,
  sectionEnd,
}: {
  element: Element;
  starts: Map<Node, number>;
  sectionEnd: number;
}): number {
  const doc = element.ownerDocument;
  const walker = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_TEXT);
  walker.currentNode = element;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const start = starts.get(node);
    if (start !== undefined) return start;
  }
  return sectionEnd;
}

/**
 * CFI of the first counted character at or after the start of an element,
 * given countSection's result: where a chapter starting there begins. Null
 * when no counted character follows in the section.
 */
export function firstCharacterCfi({
  element,
  starts,
  sectionCfi,
}: {
  element: Element;
  starts: Map<Node, number>;
  sectionCfi: string;
}): string | null {
  const doc = element.ownerDocument;
  const walker = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_TEXT);
  walker.currentNode = element;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!starts.has(node)) continue;
    const text = node.nodeValue ?? "";
    for (let offset = 0; offset < text.length; offset++) {
      const char = text.charAt(offset);
      if (!WHITESPACE.test(char) && !INVISIBLE.test(char)) {
        return cfiAt(doc, node, offset, sectionCfi);
      }
    }
  }
  return null;
}

/** Negative when CFI a comes before b in the Book, positive after, 0 when they are the same place. */
export function compareCfi({ a, b }: { a: string; b: string }): number {
  return compare(a, b);
}

/** Whether a text node's text is counted: it is not inside an element that is never shown. */
export function isCounted(node: Node): boolean {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (UNCOUNTED.has(parent.localName)) return false;
  }
  return true;
}

// eslint-disable-next-line @typescript-eslint/max-params -- hot path: runs once per Page start while counting.
function cfiAt(doc: Document, node: Node, offset: number, sectionCfi: string): string {
  const range = doc.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  return joinIndir(sectionCfi, fromRange(range));
}

/**
 * A CFI of a range of text, from its first character to just past its last:
 * `epubcfi(parent,start,end)`, as a selection or a Highlight is kept. A point
 * CFI (a Reading position, a Bookmark) is not one.
 */
export type RangeCfi = string & { readonly __brand: "RangeCfi" };

/** Whether a string is a range CFI: a parent path, then the start and the end. */
export function isRangeCfi(value: string): value is RangeCfi {
  return /^epubcfi\([^,]+,[^,]+,[^,]+\)$/.test(value);
}
