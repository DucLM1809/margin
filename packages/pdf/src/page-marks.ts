import type { PageBox } from "./page-letters";
import type { PdfStyle } from "./pdf-view";

const SVG_NS = "http://www.w3.org/2000/svg";

export type PageMark =
  | { kind: "highlight"; id: string; fill: string; lines: readonly PageBox[] }
  | { kind: "selection" | "search-match"; lines: readonly PageBox[] };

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
  // So a fill never paints over a letter.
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
