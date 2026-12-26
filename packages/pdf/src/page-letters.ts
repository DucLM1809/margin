import { TextLayer, type PDFPageProxy } from "pdfjs-dist";
import { pageTextOf } from "./page-text";

/** A box: in shares of its Page (0 to 1), or in the app's viewport (CSS px), as said where one is given. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A character: its offsets in the Page's text, and its box in shares of the Page. */
interface Letter {
  from: number;
  to: number;
  box: Box;
}

/** Characters pdf.js gives together: all on one line, one after another. */
interface Run {
  letters: [Letter, ...Letter[]];
  box: Box;
  /** Which line of the Page's text it is on. */
  line: number;
}

/** Where every character of a Page's text is on it. */
export interface PageLetters {
  text: string;
  /** In the order of the text; empty for a Page without text. */
  runs: Run[];
}

/** pdf.js lays a text layer out unturned, and leaves turning it with its Page to its viewer's CSS. */
const TURNED = new Map([
  [90, "rotate(90deg) translateY(-100%)"],
  [180, "rotate(180deg) translate(-100%, -100%)"],
  [270, "rotate(270deg) translateX(-100%)"],
]);

/** How much of its height, above and below, still counts as a run's own: half the gap to the next line. */
const LINE_GAP = 0.25;

/** Measure where a Page's characters are, on pdf.js's text layer. */
export async function readLetters({
  page,
  host,
}: {
  page: PDFPageProxy;
  /** An element in the document, to lay the Page's text out in unseen. */
  host: HTMLElement;
}): Promise<PageLetters> {
  const content = await page.getTextContent();
  const text = pageTextOf(content);
  if (text.trim() === "") return { text, runs: [] };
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
    const runs: Run[] = [];
    let at = 0;
    let index = 0;
    let line = 0;
    for (const item of content.items) {
      if (!("str" in item)) continue;
      const element = layer.textDivs[index++];
      const [first, ...rest] = element ? lettersOf({ element, at, sheet }) : [];
      if (first) {
        const letters: Run["letters"] = [first, ...rest];
        runs.push({ letters, box: around(letters.map(({ box }) => box)), line });
      }
      at += item.str.length + (item.hasEOL ? 1 : 0);
      if (item.hasEOL) line++;
    }
    return { text, runs };
  } finally {
    container.remove();
  }
}

/** The characters of a text layer's element, the first at offset `at` of the Page's text. */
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

/** Where the text from one offset to just before another is: a box for each line, in shares of the Page. */
export function linesOf({
  letters,
  from,
  to,
}: {
  letters: PageLetters;
  from: number;
  to: number;
}): Box[] {
  const lines = new Map<number, Box[]>();
  for (const run of letters.runs) {
    const boxes = run.letters.filter((letter) => letter.from < to && letter.to > from);
    if (boxes.length === 0) continue;
    lines.set(run.line, [...(lines.get(run.line) ?? []), around(boxes.map(({ box }) => box))]);
  }
  return [...lines.values()].map(around);
}

/**
 * The offset in a Page's text nearest a point (in shares of the Page): on the
 * line the point is level with, else the nearest one. Null on a Page without text.
 */
export function offsetAt({
  letters,
  point,
  size,
}: {
  letters: PageLetters;
  point: { x: number; y: number };
  /** The Page's size, as its shares aren't as wide as they are high. */
  size: { width: number; height: number };
}): number | null {
  /** How far the point is outside a box, across and down, in px. */
  const away = ({ left, top, right, bottom }: Box) => ({
    x: Math.max(left - point.x, 0, point.x - right) * size.width,
    y: Math.max(top - point.y, 0, point.y - bottom) * size.height,
  });
  let run: Run | null = null;
  let nearest = { x: Infinity, y: Infinity };
  for (const candidate of letters.runs) {
    const { x, y } = away(candidate.box);
    const { top, bottom } = candidate.box;
    const level = y <= (bottom - top) * size.height * LINE_GAP ? 0 : y;
    if (level < nearest.y || (level === nearest.y && x < nearest.x)) {
      run = candidate;
      nearest = { x, y: level };
    }
  }
  if (!run) return null;
  const [first] = run.letters;
  const last = run.letters.at(-1) ?? first;
  let letter = first;
  let closest = Infinity;
  for (const candidate of run.letters) {
    const { x, y } = away(candidate.box);
    if (Math.hypot(x, y) < closest) {
      letter = candidate;
      closest = Math.hypot(x, y);
    }
  }
  // Past the middle of the letter, the way its run is read: leftwards or turned, too.
  const [start, end, middle] = [first, last, letter].map(({ box }) => ({
    x: ((box.left + box.right) / 2) * size.width,
    y: ((box.top + box.bottom) / 2) * size.height,
  }));
  if (!start || !end || !middle) return null;
  const along = first === last ? { x: 1, y: 0 } : { x: end.x - start.x, y: end.y - start.y };
  const past =
    (point.x * size.width - middle.x) * along.x + (point.y * size.height - middle.y) * along.y;
  return past > 0 ? letter.to : letter.from;
}

/** The box around some boxes; there must be one. */
export function around(boxes: readonly Box[]): Box {
  return {
    left: Math.min(...boxes.map(({ left }) => left)),
    top: Math.min(...boxes.map(({ top }) => top)),
    right: Math.max(...boxes.map(({ right }) => right)),
    bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
  };
}
