import { TextLayer, type PDFPageProxy } from "pdfjs-dist";
import { pageTextOf } from "./page-text";

/** A box in shares of its Page, from 0 to 1. */
export interface PageBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Letter {
  from: number;
  to: number;
  box: PageBox;
}

interface Line {
  letters: Letter[];
  box: PageBox;
}

export interface PageLetters {
  text: string;
  lines: Line[];
}

/** pdf.js lays a text layer out unturned, and leaves turning it with its Page to its viewer's CSS. */
const TURNED = new Map([
  [90, "rotate(90deg) translateY(-100%)"],
  [180, "rotate(180deg) translate(-100%, -100%)"],
  [270, "rotate(270deg) translateX(-100%)"],
]);

/** How much of its height, above and below, still counts as a line's own: half the gap to the next line. */
const LINE_GAP = 0.25;

export async function readLetters({
  page,
  host,
}: {
  page: PDFPageProxy;
  host: HTMLElement;
}): Promise<PageLetters> {
  const content = await page.getTextContent();
  const text = pageTextOf(content);
  if (text.trim() === "") return { text, lines: [] };
  const viewport = page.getViewport({ scale: 1 });
  const container = document.createElement("div");
  // What pdf.js's viewer gives a text layer in its CSS, which Margin doesn't ship.
  container.style.cssText =
    "position:absolute; left:0; top:0; visibility:hidden; pointer-events:none; line-height:1; letter-spacing:normal; word-spacing:normal; text-align:initial; text-indent:0; transform-origin:0 0; text-size-adjust:none; -webkit-text-size-adjust:none; --total-scale-factor:1; --scale-round-x:0.01px; --scale-round-y:0.01px";
  container.style.transform = TURNED.get(viewport.rotation) ?? "none";
  const layer = new TextLayer({ textContentSource: content, container, viewport });
  await layer.render();
  for (const element of layer.textDivs) {
    element.style.position = "absolute";
    element.style.whiteSpace = "pre";
    element.style.transformOrigin = "0 0";
    element.style.fontSize = "calc(var(--font-height) * var(--min-font-size))";
    element.style.transform =
      "rotate(var(--rotate, 0deg)) scaleX(var(--scale-x, 1)) scale(calc(1 / var(--min-font-size)))";
  }
  host.append(container);
  try {
    const sheet = container.getBoundingClientRect();
    const lines: Line[] = [];
    let letters: Letter[] = [];
    const endLine = () => {
      const box = around(letters.map((letter) => letter.box));
      if (box) lines.push({ letters, box });
      letters = [];
    };
    let at = 0;
    let index = 0;
    for (const item of content.items) {
      if (!("str" in item)) continue;
      const element = layer.textDivs[index++];
      if (element) letters.push(...lettersOf({ element, at, sheet }));
      at += item.str.length + (item.hasEOL ? 1 : 0);
      if (item.hasEOL) endLine();
    }
    endLine();
    return { text, lines };
  } finally {
    container.remove();
  }
}

function lettersOf({
  element,
  at,
  sheet,
}: {
  element: HTMLElement;
  at: number;
  sheet: DOMRect;
}): Letter[] {
  const node = element.firstChild;
  if (!node) return [];
  // The element is as tall as the text's size; a range as its stand-in font's lines.
  const whole = element.getBoundingClientRect();
  const range = document.createRange();
  let end = 0;
  // By code point: half of one has no box of its own.
  return Array.from(node.textContent ?? "", (char) => {
    const start = end;
    end += char.length;
    range.setStart(node, start);
    range.setEnd(node, end);
    const { left, top, right, bottom } = range.getBoundingClientRect();
    return {
      from: at + start,
      to: at + end,
      box: {
        left: (Math.max(left, whole.left) - sheet.left) / sheet.width,
        top: (Math.max(top, whole.top) - sheet.top) / sheet.height,
        right: (Math.min(right, whole.right) - sheet.left) / sheet.width,
        bottom: (Math.min(bottom, whole.bottom) - sheet.top) / sheet.height,
      },
    };
  });
}

export function linesOf({
  letters,
  from,
  to,
}: {
  letters: PageLetters;
  from: number;
  to: number;
}): PageBox[] {
  return letters.lines.flatMap((line) => {
    // Most lines aren't in it: only those that are have their letters gone through.
    if ((line.letters[0]?.from ?? to) >= to || (line.letters.at(-1)?.to ?? from) <= from) return [];
    const inRange = line.letters.filter((letter) => letter.from < to && letter.to > from);
    return around(inRange.map(({ box }) => box)) ?? [];
  });
}

/** The offset in a Page's text nearest a point, or null on a Page without text. */
export function offsetAt({
  letters,
  point,
  size,
}: {
  letters: PageLetters;
  /** In shares of the Page. */
  point: { x: number; y: number };
  /** The Page's size, as its shares aren't as wide as they are high. */
  size: { width: number; height: number };
}): number | null {
  const away = ({ left, top, right, bottom }: PageBox) => ({
    x: Math.max(left - point.x, 0, point.x - right) * size.width,
    y: Math.max(top - point.y, 0, point.y - bottom) * size.height,
  });
  const line = lineNearest({ lines: letters.lines, away });
  const first = line?.letters[0];
  const last = line?.letters.at(-1);
  if (!line || !first || !last) return null;
  const letter = nearest({
    of: line.letters,
    distance: ({ box }) => Math.hypot(away(box).x, away(box).y),
  });
  if (!letter) return null;
  // Past the middle of the letter, the way its line is read: leftwards or turned, too.
  const middleOf = ({ box }: Letter) => ({
    x: ((box.left + box.right) / 2) * size.width,
    y: ((box.top + box.bottom) / 2) * size.height,
  });
  const [start, end, middle] = [middleOf(first), middleOf(last), middleOf(letter)];
  const along = first === last ? { x: 1, y: 0 } : { x: end.x - start.x, y: end.y - start.y };
  const past =
    (point.x * size.width - middle.x) * along.x + (point.y * size.height - middle.y) * along.y;
  return past > 0 ? letter.to : letter.from;
}

/**
 * The line level with a point, such as a short one it is beside, else the one
 * nearest above or below. Where the point is in a column, a line level with it
 * in another column doesn't count.
 */
function lineNearest({
  lines,
  away,
}: {
  lines: readonly Line[];
  away: (box: PageBox) => { x: number; y: number };
}): Line | null {
  const inColumn = nearest({
    of: lines.filter(({ box }) => away(box).x === 0),
    distance: ({ box }) => away(box).y,
  });
  const level = nearest({
    of: lines.filter(({ box }) => {
      const { y } = away({ ...box, ...withGap(box) });
      return y === 0 && (!inColumn || isOver({ a: box, b: inColumn.box }));
    }),
    distance: ({ box }) => away(box).x,
  });
  return level ?? inColumn ?? nearest({ of: lines, distance: ({ box }) => away(box).y });
}

/** A line's top and bottom with its half of the gaps to the lines around it. */
function withGap({ top, bottom }: PageBox): Pick<PageBox, "top" | "bottom"> {
  const gap = (bottom - top) * LINE_GAP;
  return { top: top - gap, bottom: bottom + gap };
}

/** Whether one box is above, below or on another, not beside it. */
function isOver({ a, b }: { a: PageBox; b: PageBox }): boolean {
  return a.left < b.right && b.left < a.right;
}

function nearest<T>({
  of,
  distance,
}: {
  of: readonly T[];
  distance: (candidate: T) => number;
}): T | null {
  let found: { candidate: T; at: number } | null = null;
  for (const candidate of of) {
    const at = distance(candidate);
    if (!found || at < found.at) found = { candidate, at };
  }
  return found?.candidate ?? null;
}

/** The box around some boxes, or null when there are none. */
export function around(boxes: readonly PageBox[]): PageBox | null {
  if (boxes.length === 0) return null;
  return {
    left: Math.min(...boxes.map(({ left }) => left)),
    top: Math.min(...boxes.map(({ top }) => top)),
    right: Math.max(...boxes.map(({ right }) => right)),
    bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
  };
}
