import type { Box } from "./page-letters";
import type { PdfStyle } from "./pdf-view";

const SVG_NS = "http://www.w3.org/2000/svg";

/** Something marked on a Page: where, in shares of the Page, and as what. */
export type PageMark =
  | { kind: "highlight"; id: string; fill: string; lines: readonly Box[] }
  | { kind: "selection" | "search-match"; lines: readonly Box[] };

/**
 * The marks on a Page, the last on top, to lay over it: a box for each line,
 * looking as an EPUB's do. Placed by shares of the Page, so they stay on their
 * words at any size. Fills never paint over a letter.
 */
export function drawMarks({
  marks,
  style,
}: {
  marks: readonly PageMark[];
  style: PdfStyle;
}): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText =
    "position:absolute; inset:0; width:100%; height:100%; overflow:visible; pointer-events:none; stroke-width:1.5";
  svg.style.mixBlendMode = style.night ? "lighten" : "darken";
  svg.append(...marks.map((mark) => drawMark({ mark, style })));
  return svg;
}

function drawMark({ mark, style }: { mark: PageMark; style: PdfStyle }): SVGGElement {
  const group = document.createElementNS(SVG_NS, "g");
  const outlined = mark.kind !== "highlight";
  group.style.fill = outlined ? style.selection.fill : mark.fill;
  if (outlined) group.style.stroke = style.selection.outline;
  // For tests to find them by.
  switch (mark.kind) {
    case "highlight":
      group.dataset["highlight"] = mark.id;
      break;
    case "selection":
      group.dataset["selection"] = "";
      break;
    case "search-match":
      group.dataset["searchMatch"] = "";
      break;
    default: {
      const _exhaustive: never = mark;
      return _exhaustive;
    }
  }
  const share = (value: number) => `${value * 100}%`;
  for (const { left, top, right, bottom } of mark.lines) {
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", share(left));
    rect.setAttribute("y", share(top));
    rect.setAttribute("width", share(right - left));
    rect.setAttribute("height", share(bottom - top));
    if (outlined) rect.setAttribute("rx", "2");
    group.append(rect);
  }
  return group;
}
