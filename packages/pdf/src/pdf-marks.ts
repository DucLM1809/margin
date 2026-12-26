import { around, linesOf, offsetAt, type PageBox, type PageLetters } from "./page-letters";
import { drawMarks, type PageMark } from "./page-marks";
import type { PdfStyle } from "./pdf-view";
import type { Point } from "./pdf-zoom";

/** A box in the app's viewport (CSS px). */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A place in a PDF: a Page, and a character offset in its text. */
interface PdfLocation {
  page: number;
  offset: number;
}

/** Text in a PDF, from its first character to just past its last. */
export interface PdfRange {
  start: PdfLocation;
  end: PdfLocation;
}

/** Text selected on the Screen showing. */
export interface PdfSelection extends PdfRange {
  /** As in the PDF: one line of it to a line. */
  text: string;
  /** Where it is in the app's viewport. */
  box: Box;
}

/** A Highlight to draw, filled with a CSS colour. */
export interface PdfHighlight extends PdfRange {
  id: string;
  fill: string;
}

export interface MarkedPage {
  number: number;
  paper: HTMLElement;
  letters: PageLetters;
}

/** Selecting text on the Pages showing, and the marks on them. */
export interface PdfMarks {
  /**
   * Select the text between two points in the app's viewport, and draw it; with
   * `words`, its ends widen to whole words. Replaces any selection; null (and
   * none drawn) where either point is on a Page without text.
   */
  select(span: { anchor: Point; focus: Point; words: boolean }): PdfSelection | null;
  /** How many words the Screen shows, for selecting them by keyboard. */
  wordsOnScreen(): number;
  /** Select words from the `first` to the `last`, counted from 0 as wordsOnScreen counts them. */
  selectWords(span: { first: number; last: number }): PdfSelection | null;
  clearSelection(): void;
  /** Draw these Highlights, the last on top, in place of those drawn before. */
  setHighlights(highlights: readonly PdfHighlight[]): void;
  /** The topmost Highlight at a point in the app's viewport, and where it is. */
  highlightAt(point: Point): { id: string; box: Box } | null;
  /** The first and last line on the Screen of each Highlight there, in drawing order. */
  highlightPlaces(): { id: string; first: Box; last: Box }[];
  /** Mark a Search match, in place of any before, until cleared. */
  showSearchMatch(match: PdfRange): void;
  clearSearchMatch(): void;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** Anything but whitespace and control characters, which a PDF's text may hold. */
const SHOWN = /[^\p{Cc}\s]/u;

export function createMarks({
  frame,
  showing,
  style: styleNow,
}: {
  frame: HTMLElement;
  showing: () => MarkedPage[];
  style: () => PdfStyle;
}): PdfMarks & {
  redraw(): void;
} {
  let highlights: readonly PdfHighlight[] = [];
  let selection: PdfRange | null = null;
  let searchMatch: PdfRange | null = null;
  const drawn = new WeakMap<HTMLElement, SVGSVGElement>();

  const redraw = () => {
    const style = styleNow();
    for (const page of showing()) {
      const marks: PageMark[] = highlights.map(({ id, fill, ...range }) => ({
        kind: "highlight",
        id,
        fill,
        lines: linesOn({ page, range }),
      }));
      if (selection) marks.push({ kind: "selection", lines: linesOn({ page, range: selection }) });
      if (searchMatch) {
        marks.push({ kind: "search-match", lines: linesOn({ page, range: searchMatch }) });
      }
      drawn.get(page.paper)?.remove();
      const svg = drawMarks({ marks: marks.filter(({ lines }) => lines.length > 0), style });
      page.paper.append(svg);
      drawn.set(page.paper, svg);
    }
  };

  const boxesOf = (range: PdfRange): Box[] =>
    showing().flatMap((page) => {
      const lines = linesOn({ page, range });
      if (lines.length === 0) return [];
      const { left, top, width, height } = page.paper.getBoundingClientRect();
      return lines.map((line) => ({
        left: left + line.left * width,
        top: top + line.top * height,
        right: left + line.right * width,
        bottom: top + line.bottom * height,
      }));
    });

  const inFrame = (box: Box): Box | null => {
    const { left, top, right, bottom } = frame.getBoundingClientRect();
    const seen = {
      left: Math.max(box.left, left),
      top: Math.max(box.top, top),
      right: Math.min(box.right, right),
      bottom: Math.min(box.bottom, bottom),
    };
    return seen.left < seen.right && seen.top < seen.bottom ? seen : null;
  };
  const seenBoxesOf = (range: PdfRange) => boxesOf(range).flatMap((box) => inFrame(box) ?? []);

  const placeAt = ({ x, y }: Point): PdfLocation | null => {
    const pages = showing().map((page) => ({ page, box: page.paper.getBoundingClientRect() }));
    const beside = ({ left, right }: DOMRect) => Math.max(left - x, 0, x - right);
    const [nearest] = pages.sort((a, b) => beside(a.box) - beside(b.box));
    if (!nearest) return null;
    const { page, box } = nearest;
    const view = frame.getBoundingClientRect();
    // A selection never leaves the Screen.
    const point = {
      x: (Math.min(Math.max(x, view.left), view.right) - box.left) / box.width,
      y: (Math.min(Math.max(y, view.top), view.bottom) - box.top) / box.height,
    };
    const offset = offsetAt({ letters: page.letters, point, size: box });
    return offset === null ? null : { page: page.number, offset };
  };

  const wordOn = ({ page, offset }: PdfLocation) => {
    const text = showing().find(({ number }) => number === page)?.letters.text ?? "";
    return wordAt({ text, offset });
  };

  const show = (range: PdfRange | null): PdfSelection | null => {
    selection = range;
    const text = range
      ? showing()
          .map((page) => {
            const part = partOn({ page, range });
            return part ? page.letters.text.slice(part.from, part.to) : "";
          })
          .filter((part) => part !== "")
          .join("\n")
      : "";
    const box = range && around(seenBoxesOf(range));
    if (!box || !SHOWN.test(text)) selection = null;
    redraw();
    return selection && box && { ...selection, text, box };
  };

  const words = (): PdfRange[] =>
    showing().flatMap(({ number: page, letters }) =>
      [...segmenter.segment(letters.text)].flatMap(({ index, segment, isWordLike }) => {
        if (!isWordLike) return [];
        const word = {
          start: { page, offset: index },
          end: { page, offset: index + segment.length },
        };
        return seenBoxesOf(word).length > 0 ? [word] : [];
      }),
    );

  return {
    redraw,
    select({ anchor, focus, words: whole }) {
      const [a, b] = [placeAt(anchor), placeAt(focus)];
      if (!a || !b) return show(null);
      const [start, end] = sorted(a, b);
      if (!whole) return show({ start, end });
      const collapsed = start.page === end.page && start.offset === end.offset;
      const before = wordOn({ ...end, offset: end.offset - 1 });
      // Pressed on the last half of a word's last letter, it is the word before.
      const first = wordOn(start) ?? (collapsed ? before : null);
      const last = collapsed ? first : before;
      return show({
        start: { ...start, offset: first?.from ?? start.offset },
        end: { ...end, offset: last?.to ?? end.offset },
      });
    },
    wordsOnScreen: () => words().length,
    selectWords({ first, last }) {
      const onScreen = words();
      const [from, to] = [onScreen[first], onScreen[last]];
      return show(from && to && first <= last ? { start: from.start, end: to.end } : null);
    },
    clearSelection() {
      if (selection) show(null);
    },
    setHighlights(next) {
      highlights = next;
      redraw();
    },
    highlightAt({ x, y }) {
      for (const { id, ...range } of highlights.toReversed()) {
        const boxes = seenBoxesOf(range);
        const hit = boxes.some(
          ({ left, top, right, bottom }) => left <= x && x < right && top <= y && y < bottom,
        );
        const box = hit ? around(boxes) : null;
        if (box) return { id, box };
      }
      return null;
    },
    highlightPlaces: () =>
      highlights.flatMap(({ id, ...range }) => {
        const lines = seenBoxesOf(range);
        const [first] = lines;
        const last = lines.at(-1);
        return first && last ? [{ id, first, last }] : [];
      }),
    showSearchMatch(match) {
      searchMatch = match;
      redraw();
    },
    clearSearchMatch() {
      searchMatch = null;
      redraw();
    },
  };
}

function partOn({
  page: { number, letters },
  range: { start, end },
}: {
  page: MarkedPage;
  range: PdfRange;
}): { from: number; to: number } | null {
  if (number < start.page || number > end.page) return null;
  return {
    from: number === start.page ? start.offset : 0,
    to: number === end.page ? end.offset : letters.text.length,
  };
}

function linesOn({ page, range }: { page: MarkedPage; range: PdfRange }): PageBox[] {
  const part = partOn({ page, range });
  return part ? linesOf({ letters: page.letters, ...part }) : [];
}

function sorted(a: PdfLocation, b: PdfLocation): [PdfLocation, PdfLocation] {
  return (a.page - b.page || a.offset - b.offset) <= 0 ? [a, b] : [b, a];
}

/** The word holding the character at an offset. */
function wordAt({ text, offset }: { text: string; offset: number }): {
  from: number;
  to: number;
} | null {
  const segment = segmenter.segment(text).containing(offset);
  if (!segment?.isWordLike) return null;
  return { from: segment.index, to: segment.index + segment.segment.length };
}
