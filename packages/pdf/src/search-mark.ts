import { TextLayer, type PDFPageProxy } from "pdfjs-dist";
import type { PdfMatch, PdfStyle } from "./pdf-view";

const SVG_NS = "http://www.w3.org/2000/svg";

/** A box as shares of its Page, from 0 to 1. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * A Search match's mark, to lay over its Page: a box for each line it is on,
 * looking as an EPUB's do. Placed by shares of the Page, so it stays on its
 * words at any size.
 */
export async function drawMatch({
  page,
  match,
  host,
}: {
  page: PDFPageProxy;
  match: PdfMatch;
  /** An element in the document, to lay the Page's text out in unseen. */
  host: HTMLElement;
}): Promise<SVGSVGElement> {
  const mark = document.createElementNS(SVG_NS, "svg");
  mark.setAttribute("aria-hidden", "true");
  mark.dataset["searchMatch"] = "";
  mark.style.cssText =
    "position:absolute; inset:0; width:100%; height:100%; overflow:visible; pointer-events:none; stroke-width:1.5";
  const share = (value: number) => `${value * 100}%`;
  for (const { left, top, right, bottom } of await linesOf({ page, match, host })) {
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", share(left));
    rect.setAttribute("y", share(top));
    rect.setAttribute("width", share(right - left));
    rect.setAttribute("height", share(bottom - top));
    rect.setAttribute("rx", "2");
    mark.append(rect);
  }
  return mark;
}

/** Colour a mark; as in an EPUB, its fill never paints over a letter. */
export function styleMatch({ mark, style }: { mark: SVGSVGElement; style: PdfStyle }): void {
  mark.style.fill = style.selection.fill;
  mark.style.stroke = style.selection.outline;
  mark.style.mixBlendMode = style.night ? "lighten" : "darken";
}

/** pdf.js lays a text layer out unturned, and leaves turning it with its Page to its viewer's CSS. */
const TURNED = new Map([
  [90, "rotate(90deg) translateY(-100%)"],
  [180, "rotate(180deg) translate(-100%, -100%)"],
  [270, "rotate(270deg) translateX(-100%)"],
]);

/** Where a match is on its Page, line by line, measured on pdf.js's text layer. */
async function linesOf({ page, match, host }: Parameters<typeof drawMatch>[0]): Promise<Box[]> {
  const content = await page.getTextContent();
  const viewport = page.getViewport({ scale: 1 });
  const container = document.createElement("div");
  // What pdf.js's viewer gives a text layer in its CSS, which Margin doesn't ship.
  container.style.cssText =
    "position:absolute; left:0; top:0; visibility:hidden; pointer-events:none; line-height:1; letter-spacing:normal; word-spacing:normal; text-align:initial; text-indent:0; transform-origin:0 0; text-size-adjust:none; -webkit-text-size-adjust:none; --total-scale-factor:1; --scale-round-x:0.01px; --scale-round-y:0.01px";
  container.style.transform = TURNED.get(viewport.rotation) ?? "none";
  const layer = new TextLayer({ textContentSource: content, container, viewport });
  await layer.render();
  host.append(container);
  try {
    const sheet = container.getBoundingClientRect();
    const lines: Box[] = [];
    let line: Box | null = null;
    let at = 0;
    let index = 0;
    for (const item of content.items) {
      if (!("str" in item)) continue;
      const element = layer.textDivs[index++];
      const from = Math.max(match.from - at, 0);
      const to = Math.min(match.to - at, item.str.length);
      if (element && from < to) {
        const box = boxOf({ element, from, to });
        if (box) line = line ? around(line, box) : box;
      }
      at += item.str.length + (item.hasEOL ? 1 : 0);
      if (line && (item.hasEOL || at >= match.to)) {
        lines.push(line);
        line = null;
      }
      if (at >= match.to) break;
    }
    return lines.map(({ left, top, right, bottom }) => ({
      left: (left - sheet.left) / sheet.width,
      top: (top - sheet.top) / sheet.height,
      right: (right - sheet.left) / sheet.width,
      bottom: (bottom - sheet.top) / sheet.height,
    }));
  } finally {
    container.remove();
  }
}

/** Where some characters of a text layer's element are in the viewport. */
function boxOf({
  element,
  from,
  to,
}: {
  element: HTMLElement;
  from: number;
  to: number;
}): Box | null {
  const text = element.firstChild;
  if (!text) return null;
  element.style.position = "absolute";
  element.style.whiteSpace = "pre";
  element.style.transformOrigin = "0 0";
  element.style.fontSize = "calc(var(--font-height) * var(--min-font-size))";
  element.style.transform =
    "rotate(var(--rotate, 0deg)) scaleX(var(--scale-x, 1)) scale(calc(1 / var(--min-font-size)))";
  const range = document.createRange();
  range.setStart(text, from);
  range.setEnd(text, to);
  const characters = range.getBoundingClientRect();
  // The element is as tall as the text's size; the range as its stand-in font's lines.
  const whole = element.getBoundingClientRect();
  return {
    left: Math.max(characters.left, whole.left),
    top: Math.max(characters.top, whole.top),
    right: Math.min(characters.right, whole.right),
    bottom: Math.min(characters.bottom, whole.bottom),
  };
}

function around(a: Box, b: Box): Box {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}
