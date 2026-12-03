/**
 * Selecting text and drawing on it from the app's overlay (ADR-0004): points
 * in the app's viewport become caret positions in the section's document, and
 * Highlights and the selection are drawn by foliate-js's Overlayer, an SVG in
 * the app's document laid over the section.
 */
import type { OverlayRect } from "foliate-js/overlayer.js";

/** A point in the app's viewport (CSS px), as pointer events give it. */
export interface Point {
  x: number;
  y: number;
}

/** A box in the app's viewport (CSS px). */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A place between two characters: a node and an offset in it, as Range boundaries are. */
interface Caret {
  node: Node;
  offset: number;
}

/** The caret nearest a point in a document's viewport, or null where there is none. */
export function caretAt({ doc, point }: { doc: Document; point: Point }): Caret | null {
  // Not every engine has caretPositionFromPoint yet; WebKit before 18.4 has only caretRangeFromPoint.
  if (typeof doc.caretPositionFromPoint === "function") {
    const position = doc.caretPositionFromPoint(point.x, point.y);
    return position ? { node: position.offsetNode, offset: position.offset } : null;
  }
  const range = doc.caretRangeFromPoint(point.x, point.y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}

/** The range between two carets, whichever comes first in the document. */
export function rangeBetween({
  doc,
  anchor,
  focus,
}: {
  doc: Document;
  anchor: Caret;
  focus: Caret;
}): Range {
  const range = doc.createRange();
  range.setStart(anchor.node, anchor.offset);
  range.setEnd(anchor.node, anchor.offset);
  if (range.comparePoint(focus.node, focus.offset) < 0) range.setStart(focus.node, focus.offset);
  else range.setEnd(focus.node, focus.offset);
  return range;
}

const words = new Intl.Segmenter(undefined, { granularity: "word" });

/** Widen a range's ends that fall inside words to the whole words. */
export function snapToWords(range: Range): void {
  const { startContainer, startOffset, endContainer, endOffset } = range;
  const start = wordAround({ node: startContainer, offset: startOffset });
  if (start) range.setStart(startContainer, start.start);
  const end = wordAround({ node: endContainer, offset: endOffset, before: !range.collapsed });
  if (end) range.setEnd(endContainer, end.end);
}

/**
 * The word in a text node at an offset: the one starting there or running
 * across it, or with `before`, the one ending there.
 */
function wordAround({
  node,
  offset,
  before = false,
}: {
  node: Node;
  offset: number;
  before?: boolean;
}): { start: number; end: number } | null {
  if (node.nodeType !== Node.TEXT_NODE) return null;
  const at = before ? offset - 1 : offset;
  if (at < 0) return null;
  const segment = words.segment(node.textContent ?? "").containing(at);
  if (!segment?.isWordLike) return null;
  return { start: segment.index, end: segment.index + segment.segment.length };
}

/** A word in a text node: the node, and the offsets of its first character and just past its last. */
export interface Word {
  node: Text;
  start: number;
  end: number;
}

/** The words lying wholly inside a range, in document order. */
export function wordsIn(range: Range): Word[] {
  const root = range.commonAncestorContainer;
  const nodes: Text[] = [];
  if (isText(root)) nodes.push(root);
  else if (root.ownerDocument) {
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (isText(node) && range.intersectsNode(node)) nodes.push(node);
    }
  }
  return nodes.flatMap((node) => {
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : node.length;
    return [...words.segment(node.data)].flatMap(({ index, segment, isWordLike }) => {
      const end = index + segment.length;
      return isWordLike && index >= from && end <= to ? [{ node, start: index, end }] : [];
    });
  });
}

/** Whether a node is a text node (in any window: `instanceof Text` would fail across frames). */
function isText(node: Node): node is Text {
  return node.nodeType === Node.TEXT_NODE;
}

/** Whether a node is an element (in any window, as `isText`). */
function isElement(node: Node): node is Element {
  return node.nodeType === Node.ELEMENT_NODE;
}

/** Whitespace a browser collapses in shown text; not the no-break space. */
const COLLAPSIBLE_SPACE = /[ \t\n\r\f]+/g;

/**
 * The text of a range as the reader sees it: one line per paragraph (a new
 * one wherever the text enters another block, such as a `p` or heading, or
 * passes a line break), and whitespace collapsed, so source that is
 * hard-wrapped or has no whitespace between paragraphs reads as shown.
 */
export function textOf(range: Range): string {
  const root = range.commonAncestorContainer;
  const lines: string[][] = [];
  let line: string[] = [];
  let block: Element | null = null;
  let broken = true;
  const add = (node: Text) => {
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : node.length;
    const nodeBlock = blockOf(node);
    if (broken || nodeBlock !== block) {
      line = [];
      lines.push(line);
    }
    line.push(node.data.slice(from, to));
    block = nodeBlock;
    broken = false;
  };
  if (isText(root)) add(root);
  else if (root.ownerDocument) {
    const walker = root.ownerDocument.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!range.intersectsNode(node)) continue;
      if (isText(node)) add(node);
      else if (isElement(node) && node.localName === "br") broken = true;
    }
  }
  return lines
    .map((parts) => parts.join("").replace(COLLAPSIBLE_SPACE, " ").trim())
    .filter((text) => text !== "")
    .join("\n");
}

/** The nearest element around a node laid out as a block, or null when there is none. */
function blockOf(node: Node): Element | null {
  const view = node.ownerDocument?.defaultView;
  for (let element = node.parentElement; element; element = element.parentElement) {
    const display = view?.getComputedStyle(element).display ?? "block";
    if (!display.startsWith("inline") && display !== "contents") return element;
  }
  return null;
}

/** Narrow a range to lie within `bounds`; false when nothing of it does. */
export function clampTo({ range, bounds }: { range: Range; bounds: Range }): boolean {
  if (range.compareBoundaryPoints(Range.START_TO_START, bounds) < 0) {
    range.setStart(bounds.startContainer, bounds.startOffset);
  }
  if (range.compareBoundaryPoints(Range.END_TO_END, bounds) > 0) {
    range.setEnd(bounds.endContainer, bounds.endOffset);
  }
  // START_TO_END compares the range's end with the bounds' start; END_TO_START its start with their end.
  return (
    range.compareBoundaryPoints(Range.START_TO_END, bounds) > 0 &&
    range.compareBoundaryPoints(Range.END_TO_START, bounds) < 0 &&
    !range.collapsed
  );
}

/** A Range's bounding box, from its document's viewport moved into the app's by `offset`. */
export function boxOf({ range, offset }: { range: Range; offset: Point }): Box {
  return toAppBox({ rect: range.getBoundingClientRect(), offset });
}

/** A rect in a document's viewport, moved into the app's by `offset`. */
export function toAppBox({ rect, offset }: { rect: DOMRectReadOnly; offset: Point }): Box {
  return {
    left: rect.left + offset.x,
    top: rect.top + offset.y,
    right: rect.right + offset.x,
    bottom: rect.bottom + offset.y,
  };
}

const SVG_NS = "http://www.w3.org/2000/svg";

function rectsElement(rects: readonly OverlayRect[]): SVGGElement {
  const g = document.createElementNS(SVG_NS, "g");
  for (const { left, top, width, height } of rects) {
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", String(left));
    rect.setAttribute("y", String(top));
    rect.setAttribute("width", String(width));
    rect.setAttribute("height", String(height));
    g.append(rect);
  }
  return g;
}

/** Draw a Highlight: its lines filled with a CSS colour. */
export function drawFill(rects: OverlayRect[], { fill }: { fill: string }): SVGGElement {
  const g = rectsElement(rects);
  g.style.fill = fill;
  return g;
}

/** Draw the selection: its lines filled, each with an outline. */
export function drawSelection(
  rects: OverlayRect[],
  { fill, outline }: { fill: string; outline: string },
): SVGGElement {
  const g = rectsElement(rects);
  g.style.fill = fill;
  g.style.stroke = outline;
  g.style.strokeWidth = "1.5";
  for (const rect of g.children) rect.setAttribute("rx", "2");
  return g;
}
