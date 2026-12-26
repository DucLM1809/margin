import { TextLayer, type PDFPageProxy } from "pdfjs-dist";
import { pageTextOf } from "./page-text";

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Letter {
  from: number;
  to: number;
  box: Box;
}

interface Run {
  letters: Letter[];
  box: Box;
  line: number;
}

export interface PageLetters {
  text: string;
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

export async function readLetters({
  page,
  host,
}: {
  page: PDFPageProxy;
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
      const letters = element ? lettersOf({ element, at, sheet }) : [];
      const box = around(letters.map((letter) => letter.box));
      if (box) runs.push({ letters, box, line });
      at += item.str.length + (item.hasEOL ? 1 : 0);
      if (item.hasEOL) line++;
    }
    return { text, runs };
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
}): Box[] {
  const lines = new Map<number, Box[]>();
  for (const run of letters.runs) {
    const inRange = run.letters.filter((letter) => letter.from < to && letter.to > from);
    if (inRange.length === 0) continue;
    lines.set(run.line, [...(lines.get(run.line) ?? []), ...inRange.map(({ box }) => box)]);
  }
  return [...lines.values()].flatMap((boxes) => around(boxes) ?? []);
}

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
  const first = run?.letters[0];
  const last = run?.letters.at(-1);
  if (!run || !first || !last) return null;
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

/** The box around some boxes, or null when there are none. */
export function around(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  return {
    left: Math.min(...boxes.map(({ left }) => left)),
    top: Math.min(...boxes.map(({ top }) => top)),
    right: Math.max(...boxes.map(({ right }) => right)),
    bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
  };
}
