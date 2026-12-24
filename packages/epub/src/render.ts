import { EPUB, type Section } from "foliate-js/epub.js";
import { fromRange, joinIndir } from "foliate-js/epubcfi.js";
import { Overlayer } from "foliate-js/overlayer.js";
import "foliate-js/paginator.js";
import type { Paginator } from "foliate-js/paginator.js";
import { BlobReader, ZipReader } from "foliate-js/vendor/zip.js";
import {
  boxOf,
  caretAt,
  clampTo,
  drawFill,
  drawSelection,
  rangeBetween,
  snapToWords,
  textOf,
  toAppBox,
  wordsIn,
  type Box,
  type Point,
} from "./overlay";
import { createCurl, type Curl, type CurlLook, type HeldPage, type TurnDirection } from "./curl";
import { EpubRejection } from "./inspect";
import { isRangeCfi, type RangeCfi } from "./positions";
import { headOf } from "./section";
import { sharedSections } from "./sections";
import { zipLoader } from "./zip";

/**
 * The reader shows a Spread when its area is at least this wide (px), else one
 * Screen. The web app's wide layout starts earlier, at WIDE_MIN_WIDTH; there
 * the area is the page frame, so a Spread needs a window of about 1,184 px, or
 * about 1,484 px while the Contents side panel is open.
 */
export const SPREAD_MIN_WIDTH = 1024;

/**
 * Window width (px) from which the web app takes the desktop artboards: the
 * sidebar beside each view. Narrower, it takes the phone artboards (ADR-0005):
 * a tab bar under each view, and the reader always shows a single Screen.
 */
export const DESKTOP_MIN_WIDTH = 768;

/** Width of the web app's Contents side panel on wide windows (px). */
export const CONTENTS_PANEL_WIDTH = 300;

/**
 * Window width (px) from which the web app's reader takes its wide layout: the
 * page framed on the backdrop with round Previous and Next buttons beside it
 * (52 px each, 12 px gaps, 16 px padding: 160 px), Contents as a side panel and
 * Text & theme as a popover. It is the narrowest window that holds the panel
 * and a single Screen of at least 440 px beside it.
 */
export const WIDE_MIN_WIDTH = CONTENTS_PANEL_WIDTH + 160 + 440;

/** Width of each margin column the web app's reader shows Notes in, beside a Spread (px). */
export const MARGIN_COLUMN_WIDTH = 160;

/**
 * Width of the web app's reader area (the window, less the Contents side panel
 * while it is open) from which each Screen of a Spread gets a margin column
 * for its Notes: the round turn buttons and their padding (160 px, as in
 * WIDE_MIN_WIDTH), a column on each side with a 12 px gap to the page, and a
 * page frame wide enough for a Spread. Narrower, Notes show as markers in the text.
 */
export const MARGIN_NOTES_MIN_WIDTH = 160 + 2 * (MARGIN_COLUMN_WIDTH + 12) + SPREAD_MIN_WIDTH;

/**
 * Book content may load nothing from the network and run no script: only the
 * Book's own resources, which arrive as blob URLs. Inline styles stay allowed
 * because books (and the reader's injected Reading settings) rely on them.
 */
export const BOOK_CONTENT_POLICY = [
  "default-src 'none'",
  "img-src blob: data:",
  "media-src blob: data:",
  "font-src blob: data:",
  "style-src blob: data: 'unsafe-inline'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

/**
 * Why the Screen changed: the user turned a Page, jumped to a place (a
 * chapter or a Bookmark), or the Book was laid out again (opened, resized,
 * restyled) with neither.
 */
export type ScreenChange = "page-turn" | "jump" | "layout";

/** Longest Relocation.text handed over, in characters. */
const SCREEN_TEXT_LENGTH = 400;

/** A Screen the reader moved to. */
export interface Relocation {
  /** CFI of the Screen's first visible character. */
  cfi: string;
  /** CFI just past the Screen's last visible character. */
  end: string;
  /** The start of the Screen's text, whitespace collapsed (at most SCREEN_TEXT_LENGTH characters). */
  text: string;
  cause: ScreenChange;
  /** Whether this is the Book's last Screen. */
  atEnd: boolean;
}

/** How a Page turn looks: the page curling over like paper, a short fade (FADE_DURATION), or none. */
export const PAGE_TURN_STYLES = ["curl", "fade", "none"] as const;
export type PageTurnStyle = (typeof PAGE_TURN_STYLES)[number];

/** How a Book's text looks: the Reading settings, as CSS values. */
export interface BookStyle {
  /** CSS font-family list for the text. */
  fontFamily: string;
  /**
   * `@font-face` rules for the faces in fontFamily. Book content may only load
   * fonts from blob: URLs, so the reader fetches each url() and serves it as one.
   */
  fontFaces: string;
  /** Text size, in CSS px. */
  fontSize: number;
  /** Unitless line height. */
  lineHeight: number;
  /** Space between each Screen's text and its left and right edges (px). */
  margin: number;
  /** CSS colour of the text. */
  color: string;
  /** CSS colour of the page: the container's background, which a curling page takes with it. */
  paper: string;
  /**
   * Whether the page is light with darker text, or dark with lighter text.
   * Highlights and the selection are drawn behind the text either way: their
   * fills never paint over a letter.
   */
  tone: "light" | "dark";
  /** CSS colours of the selection's fill and outline. */
  selection: { fill: string; outline: string };
  pageTurn: PageTurnStyle;
}

/** Text selected on the Screen showing. */
export interface TextSelection {
  cfi: RangeCfi;
  /** The selected text, as plain text: one line per paragraph (see `textOf`). */
  text: string;
  /** Where it is in the app's viewport. */
  box: Box;
}

/** A Highlight as the reader draws it: a range CFI filled with a CSS colour. */
export interface DrawnHighlight {
  id: string;
  cfi: RangeCfi;
  fill: string;
}

/** A Highlight drawn where the reader tapped: its id, and where it is in the app's viewport. */
export interface HighlightHit {
  id: string;
  box: Box;
}

/**
 * Where a Highlight drawn on the Screen showing is, in the app's viewport: its
 * first and last line there (the same box when it fits on one line).
 */
export interface HighlightPlace {
  id: string;
  first: Box;
  last: Box;
}

/** A Book laid out in Screens inside a container element. */
export interface BookView {
  /** Turn to the next Screen. */
  next(): Promise<void>;
  /** Turn to the previous Screen. */
  prev(): Promise<void>;
  /**
   * Take hold of the page, to turn it by hand with the Curl page-turn style.
   * Null, having done nothing, when it can't be: with another style, at the
   * Book's first or last Screen, in a Spread, or before the Screen turned to is
   * ready. A held page springs back when anything else moves the Book.
   */
  grabPage(grab: { direction: TurnDirection; at: Point }): HeldPage | null;
  /** Show the Screen holding the place a CFI points to (a chapter's start, a Bookmark). */
  goTo(cfi: string): Promise<void>;
  /**
   * Show the Screen holding a Reading position that was saved elsewhere (on
   * another Device). The Screen change is a "layout", so the reader doesn't
   * save the Screen's own start over the position it was given.
   */
  follow(cfi: string): Promise<void>;
  /**
   * Restyle the text and lay it out again, keeping the Screen on the
   * character the Screen started with before (the Reading position).
   * Resolves once the new style is in place.
   */
  setStyle(style: BookStyle): Promise<void>;
  /**
   * Select the text between two points in the app's viewport, as far as it
   * lies on the Screen showing, and draw it; with `words`, its ends widen to
   * whole words. Replaces any selection; null (and none drawn) where the
   * points hold no text.
   */
  select(span: { anchor: Point; focus: Point; words: boolean }): TextSelection | null;
  /** How many words the Screen showing holds, for selecting them by keyboard. */
  wordsOnScreen(): number;
  /**
   * Select words of the Screen showing, from the `first` to the `last` (counted
   * from 0 as wordsOnScreen counts them, both included), and draw it. Replaces
   * any selection; null (and none drawn) when either is not on the Screen.
   */
  selectWords(span: { first: number; last: number }): TextSelection | null;
  /** Stop drawing the selection. */
  clearSelection(): void;
  /**
   * Draw these Highlights, in this order (the last on top), wherever they are
   * shown from now on, in place of those drawn before.
   */
  setHighlights(highlights: readonly DrawnHighlight[]): void;
  /** The topmost Highlight drawn at a point in the app's viewport, and where it is, if any. */
  highlightAt(point: Point): HighlightHit | null;
  /** The Highlights drawn on the Screen showing, in drawing order, and where each is. */
  highlightPlaces(): HighlightPlace[];
  /**
   * Mark a Search match: its text outlined as the selection is (never in a
   * Highlight colour) wherever it is shown, until cleared or another replaces
   * it. It is only drawn; it is never saved.
   */
  showSearchMatch(cfi: RangeCfi): void;
  /** Stop marking the Search match. */
  clearSearchMatch(): void;
  /** Remove the Book from the container and free what it holds. */
  destroy(): void;
}

export interface ShowBookOptions {
  /** The EPUB file. */
  file: Blob;
  /** Element the Book fills; its width decides between one Screen and a Spread. */
  container: HTMLElement;
  /** CFI to open at (the Screen containing it), or null for the Book's first Screen. */
  position: string | null;
  /** How the text looks to begin with; change it with BookView.setStyle. */
  style: BookStyle;
  /** Called each time the Screen changes. */
  onRelocate: (relocation: Relocation) => void;
}

/** How long a Fade Page turn takes, out and back in (ms). */
const FADE_DURATION = 320;

/** Elements whose text is code, and everything inside them: they keep the book's own face. */
const CODE_ELEMENTS = ["pre", "code", "kbd", "samp", "tt"]
  .flatMap((element) => [element, `${element} *`])
  .join(", ");

/**
 * The Reading settings as the two stylesheets foliate-js puts around a
 * section's own CSS: defaults before it, and after it what the user's choice
 * must win over (the face, line spacing and colours).
 */
function readingCss({
  style,
  fontFaces,
}: {
  style: BookStyle;
  fontFaces: string;
}): [before: string, after: string] {
  const before = `
    ${fontFaces}
    html {
      color: ${style.color};
      font-family: ${style.fontFamily};
      font-size: ${style.fontSize}px;
      line-height: ${style.lineHeight};
      hanging-punctuation: allow-end last;
      -webkit-text-size-adjust: none;
      text-size-adjust: none;
    }
  `;
  // The face goes on every element, not just the page: many EPUBs (Calibre's
  // among them) set a font on their own paragraphs, which beats one inherited
  // from the page. Code keeps the book's monospace face.
  const after = `
    html, body {
      background: transparent !important;
      color: ${style.color} !important;
    }
    html, body, body :not(${CODE_ELEMENTS}) {
      font-family: ${style.fontFamily} !important;
    }
    p, li, blockquote, dd {
      line-height: ${style.lineHeight} !important;
    }
    a:any-link {
      color: inherit !important;
    }
  `;
  return [before, after];
}

// Blob URLs of font files, by URL: fetched once, kept for the page's lifetime.
const fontBlobs = new Map<string, Promise<string>>();

function fontBlobUrl(url: string): Promise<string> {
  const known = fontBlobs.get(url);
  if (known) return known;
  const loaded = fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error(`Font ${url}: HTTP ${response.status}`);
      return response.blob();
    })
    .then((blob) => URL.createObjectURL(blob));
  fontBlobs.set(url, loaded);
  loaded.catch(() => fontBlobs.delete(url));
  return loaded;
}

/**
 * `@font-face` rules with their WOFF2 files as blob URLs, which the book
 * content policy allows. Other formats are dropped (every browser Margin
 * supports reads WOFF2); a file that can't be fetched keeps its URL, which
 * the policy blocks, so the text falls back to the next face in the list.
 */
async function withBlobFonts(fontFaces: string): Promise<string> {
  const css = fontFaces.replace(/,\s*url\([^)]*\)\s*format\(["']woff["']\)/g, "");
  const urls = new Set(
    [...css.matchAll(/url\((["']?)([^"')]+)\1\)/g)].flatMap(([, , url]) =>
      url === undefined || /^(blob|data):/.test(url) ? [] : [url],
    ),
  );
  let local = css;
  await Promise.all(
    [...urls].map(async (url) => {
      try {
        const blob = await fontBlobUrl(new URL(url, document.baseURI).href);
        local = local.replaceAll(url, blob);
      } catch {
        // Keep the original URL: blocked, so the fallback face shows.
      }
    }),
  );
  return local;
}

/** Space above and below the text, kept free for the reader's chrome (px). */
const BLOCK_MARGIN = 64;

/**
 * Show a Book in a sandboxed iframe (no scripts, a strict content policy) laid
 * out in Screens, starting at the Screen containing `position`, or the first
 * Screen. Throws an EpubRejection when the file can't be shown.
 */
export async function showBook({
  file,
  container,
  position,
  style: initialStyle,
  onRelocate,
}: ShowBookOptions): Promise<BookView> {
  const zip = new ZipReader(new BlobReader(file));
  let book: EPUB | undefined;
  const paginator = document.createElement("foliate-paginator");
  let style = initialStyle;
  const resize = new ResizeObserver(() => {
    // A page part-way over was drawn for the old size.
    curl?.hurry();
    for (const shown of [paginator, ...(curl?.twins() ?? [])]) {
      fitLayout({ paginator: shown, container, style });
    }
  });

  const destroy = () => {
    resize.disconnect();
    curl?.destroy();
    curl = null;
    paginator.removeEventListener("relocate", relocate);
    paginator.removeEventListener("create-overlayer", attachOverlayer);
    if (paginator.isConnected) {
      paginator.destroy();
      paginator.remove();
    }
    book?.destroy();
    void zip.close().catch(() => {});
  };

  function relocate(event: Event) {
    const detail = detailOf(event);
    const section = isRelocation(detail) ? book?.sections[detail.index] : undefined;
    if (!section || !isRelocation(detail)) return;
    visible = detail.range;
    const start = startPastWhitespace(detail.range);
    const end = detail.range.cloneRange();
    end.collapse(false);
    onRelocate({
      cfi: joinIndir(section.cfi, fromRange(start)),
      end: joinIndir(section.cfi, fromRange(end)),
      text: screenText(detail.range),
      // foliate-js lays out again (a resize, a restyle) by going back to its
      // anchor. That is never the turn or jump itself, even while one is still
      // settling: the reader's chrome hidden or shown just after a turn must not
      // be saved as the Reading position.
      cause: detail.reason === "anchor" ? "layout" : (moving ?? "layout"),
      atEnd: paginator.atEnd,
    });
    curl?.prepare();
  }
  // Set while a Page turn, jump or follow is under way: the Screen changes it causes are that.
  let moving: ScreenChange | null = null;

  // The text on the Screen showing, in the section's document.
  let visible: Range | null = null;
  let highlights: readonly DrawnHighlight[] = [];
  let selection: Range | null = null;
  let searchMatch: RangeCfi | null = null;

  /**
   * The section showing, once its Overlayer is attached: its index, document
   * and Overlayer, and its frame's box in the app's viewport.
   */
  function currentSection() {
    const contents = paginator.getContents()[0];
    if (!contents?.overlayer) return null;
    const frame = contents.doc.defaultView?.frameElement;
    if (!frame) return null;
    return { ...contents, overlayer: contents.overlayer, frameBox: frame.getBoundingClientRect() };
  }

  /** Draw the Highlights in a section, then the Search match and the selection over them. */
  function drawAll(section: DrawnSection) {
    section.overlayer.remove(SELECTION_KEY);
    drawn = drawSaved(section);
    if (selection) {
      section.overlayer.add(SELECTION_KEY, selection, drawSelection, style.selection);
    }
  }
  // The Highlights drawn in the section showing, in drawing order, each with its text.
  let drawn: DrawnRange[] = [];
  const drawnOn = new WeakMap<Overlayer, DrawnRange[]>();

  /** Draw all but the selection, which belongs to the Screen showing alone. */
  function drawSaved({ overlayer, doc, index }: DrawnSection): DrawnRange[] {
    overlayer.element.style.mixBlendMode = blendOf(style);
    for (const { id } of drawnOn.get(overlayer) ?? []) overlayer.remove(highlightKey(id));
    overlayer.remove(SEARCH_MATCH_KEY);
    const now: DrawnRange[] = [];
    for (const { id, cfi, fill } of highlights) {
      const range = rangeIn({ cfi, doc, index });
      if (!range) continue;
      overlayer.add(highlightKey(id), range, drawFill, { fill });
      now.push({ id, range });
    }
    const match = searchMatch && rangeIn({ cfi: searchMatch, doc, index });
    if (match) overlayer.add(SEARCH_MATCH_KEY, match, drawSelection, style.selection);
    drawnOn.set(overlayer, now);
    return now;
  }

  /** Where a CFI points in a section's document, if it is in that section and still resolves. */
  function rangeIn({ cfi, doc, index }: { cfi: RangeCfi; doc: Document; index: number }) {
    try {
      const resolved = book?.resolveCFI(cfi);
      if (resolved?.index !== index) return null;
      const range = resolved.anchor(doc);
      return range && "getClientRects" in range ? range : null;
    } catch {
      // A malformed CFI, or one that no longer finds its text: not drawn.
      return null;
    }
  }

  function attachOverlayer(event: Event) {
    const section = withOverlayer(event);
    if (!section) return;
    selection = null;
    drawAll(section);
  }

  let curl: Curl | null = null;
  let look: CurlLook = { css: ["", ""], paper: style.paper, tone: style.tone };

  function attachTwinOverlayer(event: Event) {
    const section = withOverlayer(event);
    if (section) drawSaved(section);
  }

  function refreshTwins() {
    for (const { overlayer, doc, index } of curl?.twins().flatMap((t) => t.getContents()) ?? []) {
      if (overlayer) drawSaved({ overlayer, doc, index });
    }
  }

  function applyStyle({ sections, fontFaces }: { sections: Section[]; fontFaces: string }) {
    look = { css: readingCss({ style, fontFaces }), paper: style.paper, tone: style.tone };
    paginator.setStyles(look.css);
    if (style.pageTurn !== "curl") {
      curl?.destroy();
      curl = null;
      return;
    }
    curl ??= createCurl({
      container,
      book: paginator,
      sections,
      look: () => look,
      fit: (twin) => fitLayout({ paginator: twin, container, style }),
      onOverlayer: attachTwinOverlayer,
    });
    refreshTwins();
    curl.prepare();
  }

  let sections: Section[];
  try {
    book = await new EPUB(await zipLoader(zip)).init();
    sections = sharedSections(book);
    book.transformTarget.addEventListener("data", lockDownContent);

    paginator.setAttribute("margin", `${BLOCK_MARGIN}px`);
    fitLayout({ paginator, container, style });
    paginator.addEventListener("relocate", relocate);
    paginator.addEventListener("create-overlayer", attachOverlayer);
    container.append(paginator);
    paginator.open({ sections, transformTarget: book.transformTarget });
    applyStyle({ sections, fontFaces: await withBlobFonts(style.fontFaces) });
    resize.observe(container);

    await paginator.goTo(startOf({ book, position }));
  } catch (error) {
    destroy();
    if (error instanceof EpubRejection) throw error;
    throw new EpubRejection("damaged", { cause: error });
  }

  // foliate-js ignores turns while one is under way; queue one instead, so a
  // quick second tap or key press isn't lost, but holding a key can't pile up turns.
  let moves = Promise.resolve();
  let waiting = 0;
  const queue = ({ cause, go }: { cause: ScreenChange; go: () => Promise<void> }) => {
    waiting++;
    moves = moves
      .then(async () => {
        moving = cause;
        try {
          if (paginator.isConnected) await go();
        } finally {
          moving = null;
        }
      })
      .finally(() => waiting--);
    return moves;
  };
  const move = (change: { cause: ScreenChange; go: () => Promise<void> }) => {
    // Nobody waits for a page still curling over.
    curl?.hurry();
    return queue(change);
  };
  const turns = {
    forward: { go: () => paginator.next(), canTurn: () => !paginator.atEnd },
    back: { go: () => paginator.prev(), canTurn: () => !paginator.atStart },
  };
  const turn = (direction: TurnDirection) => {
    const { go, canTurn } = turns[direction];
    if (waiting >= 2) return moves;
    return move({
      cause: "page-turn",
      go: async () => {
        if (!canTurn()) return go();
        switch (style.pageTurn) {
          case "none":
            return go();
          case "fade":
            return fadeAround({ paginator, go });
          case "curl":
            // Another turn is already asked for: skip to it.
            if (waiting > 1) return go();
            if (await curl?.turn({ direction, go })) return;
            return fadeAround({ paginator, go });
          default: {
            const _exhaustive: never = style.pageTurn;
            return _exhaustive;
          }
        }
      },
    });
  };

  // Each restyle waits for its fonts; only the latest one asked for applies.
  let restyles = 0;
  const setStyle = async (next: BookStyle) => {
    const ticket = ++restyles;
    const fontFaces = await withBlobFonts(next.fontFaces);
    // A turn still under way would count its Screens in the new layout, and land on another.
    curl?.hurry();
    await moves.catch(() => {});
    if (ticket !== restyles || !paginator.isConnected) return;
    style = next;
    const section = currentSection();
    if (section) section.overlayer.element.style.mixBlendMode = blendOf(style);
    // foliate-js lays the section out again and goes back to the Screen
    // holding the character the last Screen started with.
    applyStyle({ sections, fontFaces });
    fitLayout({ paginator, container, style });
  };

  /**
   * Draw a range of the Screen showing as the selection, in place of any
   * before, and say what it is; null (and none drawn) for no range, or one
   * holding no text.
   */
  const showSelection = (range: Range | null): TextSelection | null => {
    const section = currentSection();
    section?.overlayer.remove(SELECTION_KEY);
    selection = null;
    const sectionCfi = section ? book?.sections[section.index]?.cfi : undefined;
    if (!range || !section || sectionCfi === undefined) return null;
    const text = textOf(range);
    const cfi = joinIndir(sectionCfi, fromRange(range));
    if (text === "" || !isRangeCfi(cfi)) return null;
    selection = range;
    section.overlayer.add(SELECTION_KEY, range, drawSelection, style.selection);
    const offset = offsetOf(section.frameBox);
    return { cfi, text, box: boxOf({ range, offset }) };
  };

  return {
    next: () => turn("forward"),
    prev: () => turn("back"),
    grabPage({ direction, at }) {
      const { go, canTurn } = turns[direction];
      if (waiting > 0 || !canTurn()) return null;
      const grabbed = curl?.grab({ direction, at, go });
      if (!grabbed) return null;
      void queue({ cause: "page-turn", go: () => grabbed.settled });
      return grabbed.page;
    },
    goTo: (cfi) =>
      move({ cause: "jump", go: () => paginator.goTo(startOf({ book, position: cfi })) }),
    follow: (cfi) =>
      move({ cause: "layout", go: () => paginator.goTo(startOf({ book, position: cfi })) }),
    setStyle,
    select({ anchor, focus, words }) {
      const section = currentSection();
      if (!section || !visible) return showSelection(null);
      const { doc, frameBox } = section;
      const offset = offsetOf(frameBox);
      // Caret positions come only from points over the page frame, and over
      // the section's frame, which leaves out the space above and below the text.
      const page = container.getBoundingClientRect();
      const top = Math.max(page.top, frameBox.top);
      const bottom = Math.min(page.bottom, frameBox.bottom);
      const caretFrom = ({ x, y }: Point) =>
        caretAt({
          doc,
          point: {
            x: Math.min(Math.max(x, page.left), page.right - 1) - offset.x,
            y: Math.min(Math.max(y, top), bottom - 1) - offset.y,
          },
        });
      const start = caretFrom(anchor);
      const end = caretFrom(focus);
      if (!start || !end) return showSelection(null);
      const range = rangeBetween({ doc, anchor: start, focus: end });
      if (words) snapToWords(range);
      // A selection never leaves the Screen.
      return showSelection(clampTo({ range, bounds: visible }) ? range : null);
    },
    wordsOnScreen: () => (visible ? wordsIn(visible).length : 0),
    selectWords({ first, last }) {
      const onScreen = visible ? wordsIn(visible) : [];
      const from = onScreen[first];
      const to = onScreen[last];
      if (!from || !to || first > last) return showSelection(null);
      const range = from.node.ownerDocument.createRange();
      range.setStart(from.node, from.start);
      range.setEnd(to.node, to.end);
      return showSelection(range);
    },
    clearSelection() {
      selection = null;
      currentSection()?.overlayer.remove(SELECTION_KEY);
    },
    setHighlights(next) {
      highlights = next;
      const section = currentSection();
      if (section) drawAll(section);
      refreshTwins();
    },
    highlightPlaces() {
      const section = currentSection();
      if (!section) return [];
      const offset = offsetOf(section.frameBox);
      const page = container.getBoundingClientRect();
      return drawn.flatMap(({ id, range }) => {
        // The section's frame runs on past the Screen to its left and right: keep the lines on it.
        const lines = [...range.getClientRects()]
          .map((rect) => toAppBox({ rect, offset }))
          .filter(({ left, right, top, bottom }) => {
            const centre = (left + right) / 2;
            return right > left && bottom > top && centre >= page.left && centre <= page.right;
          });
        const [first] = lines;
        const last = lines.at(-1);
        return first && last ? [{ id, first, last }] : [];
      });
    },
    showSearchMatch(cfi) {
      searchMatch = cfi;
      const section = currentSection();
      if (section) drawAll(section);
      refreshTwins();
    },
    clearSearchMatch() {
      searchMatch = null;
      currentSection()?.overlayer.remove(SEARCH_MATCH_KEY);
      refreshTwins();
    },
    highlightAt(point) {
      const section = currentSection();
      if (!section) return null;
      const { overlayer, frameBox } = section;
      const offset = offsetOf(frameBox);
      const local = { x: point.x - offset.x, y: point.y - offset.y };
      const hit = overlayer.hitTest(local);
      if (hit.length === 0) return null;
      const [key, range] = hit;
      if (key === SEARCH_MATCH_KEY) {
        // The Search match is drawn over the Highlights: a tap on it opens the topmost one under it.
        const under = drawn.findLast((highlight) =>
          [...highlight.range.getClientRects()].some(
            ({ left, top, right, bottom }) =>
              top <= local.y && left <= local.x && bottom > local.y && right > local.x,
          ),
        );
        return under ? { id: under.id, box: boxOf({ range: under.range, offset }) } : null;
      }
      if (!key.startsWith(HIGHLIGHT_PREFIX)) return null;
      return { id: key.slice(HIGHLIGHT_PREFIX.length), box: boxOf({ range, offset }) };
    },
    destroy,
  };
}

/** How far a section frame's document is from the app's viewport: the frame's top left corner. */
function offsetOf(frameBox: DOMRect): Point {
  return { x: frameBox.left, y: frameBox.top };
}

/** What a foliate-js CustomEvent carries, unchecked. */
function detailOf(event: Event): unknown {
  return event instanceof CustomEvent ? event.detail : null;
}

const HIGHLIGHT_PREFIX = "highlight:";
const SELECTION_KEY = "selection";
const SEARCH_MATCH_KEY = "search-match";
const highlightKey = (id: string) => `${HIGHLIGHT_PREFIX}${id}`;

/**
 * How Highlights and the selection mix with the text under them: on a light
 * page each pixel keeps the darker of the fill and the text, on a dark page
 * the lighter, so the page takes the fill and every letter keeps its colour.
 */
function blendOf(style: BookStyle): "darken" | "lighten" {
  return style.tone === "light" ? "darken" : "lighten";
}

/** A section showing, and what draws over its text. */
interface DrawnSection {
  overlayer: Overlayer;
  doc: Document;
  index: number;
}

/** A Highlight drawn, and its text. */
interface DrawnRange {
  id: string;
  range: Range;
}

/** Gives the section a `create-overlayer` event names its Overlayer. */
function withOverlayer(event: Event): DrawnSection | null {
  const detail = detailOf(event);
  if (!isOverlayerRequest(detail)) return null;
  const overlayer = new Overlayer(detail.doc);
  detail.attach(overlayer);
  return { overlayer, doc: detail.doc, index: detail.index };
}

/** What foliate-js's `create-overlayer` event carries: a section's document and how to attach one. */
interface OverlayerRequest {
  doc: Document;
  index: number;
  attach: (overlayer: Overlayer) => void;
}

function isOverlayerRequest(detail: unknown): detail is OverlayerRequest {
  if (typeof detail !== "object" || detail === null) return false;
  if (!("index" in detail) || typeof detail.index !== "number") return false;
  if (!("attach" in detail) || typeof detail.attach !== "function") return false;
  // The document belongs to the iframe's window, so `instanceof Document` would fail.
  return (
    "doc" in detail &&
    typeof detail.doc === "object" &&
    detail.doc !== null &&
    "createRange" in detail.doc
  );
}

/**
 * Where a Screen starts, past any whitespace it opens with. A space that ends
 * the previous column's last line can open the visible range, yet it is drawn
 * in that column: going back to it (reopening the Book) would show the Screen
 * before.
 */
function startPastWhitespace(range: Range): Range {
  const start = range.cloneRange();
  start.collapse(true);
  const node = start.startContainer;
  if (node.nodeType !== node.TEXT_NODE) return start;
  const text = node.textContent ?? "";
  let offset = start.startOffset;
  while (offset < text.length && /\s/.test(text.charAt(offset))) offset++;
  if (offset < text.length) start.setStart(node, offset);
  return start;
}

/** The start of a Screen's text, whitespace collapsed, for a Bookmark's snippet. */
function screenText(range: Range): string {
  // Plenty of raw text to fill SCREEN_TEXT_LENGTH once runs of whitespace are collapsed.
  return range
    .toString()
    .slice(0, SCREEN_TEXT_LENGTH * 4)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SCREEN_TEXT_LENGTH);
}

/**
 * Fade the Screen out, turn, and fade the new Screen in: FADE_DURATION in all.
 * Settles once the turn is done, not after the fade-in: until it settles any
 * Screen change counts as the turn, and a relayout during the fade-in (the
 * reader's chrome hidden or shown) must not be saved as a Reading position.
 */
async function fadeAround({
  paginator,
  go,
}: {
  paginator: Paginator;
  go: () => Promise<void>;
}): Promise<void> {
  const half = FADE_DURATION / 2;
  const out = paginator.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: half,
    easing: "ease-in",
    fill: "forwards",
  });
  try {
    await out.finished;
    await go();
  } finally {
    const back = paginator.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: half,
      easing: "ease-out",
    });
    out.cancel();
    void back.finished.catch(() => {});
  }
}

/**
 * Where to open: the section and Range a Reading position points to, or the
 * first linear section when there is none or it no longer resolves.
 */
function startOf({ book, position }: { book: EPUB; position: string | null }) {
  if (position) {
    try {
      const { index, anchor } = book.resolveCFI(position);
      if (book.sections[index]) {
        // A CFI that no longer finds its place opens at the section's start.
        const safeAnchor = (doc: Document) => {
          try {
            return anchor(doc) ?? 0;
          } catch {
            return 0;
          }
        };
        return { index, anchor: safeAnchor };
      }
    } catch {
      // A malformed CFI: open at the start rather than not at all.
    }
  }
  const first = book.sections.findIndex((section) => section.linear !== "no");
  return { index: Math.max(0, first) };
}

/**
 * One Screen below SPREAD_MIN_WIDTH, a Spread of two at or above it; and the
 * side margins, which alone set the line length. foliate-js caps each column
 * (720px by default), handing any width past the cap to the sides, so the cap
 * is the width shared between the columns. Its gap is a share of the width,
 * and the text then sits that share in from each side, so the share is the
 * margin over the width.
 */
function fitLayout({
  paginator,
  container,
  style,
}: {
  paginator: Paginator;
  container: HTMLElement;
  style: BookStyle;
}) {
  const width = container.clientWidth;
  const columns = width >= SPREAD_MIN_WIDTH ? "2" : "1";
  if (paginator.getAttribute("max-column-count") !== columns) {
    paginator.setAttribute("max-column-count", columns);
  }
  if (width <= 0) return;
  const columnWidth = `${Math.ceil(width / Number(columns))}px`;
  if (paginator.getAttribute("max-inline-size") !== columnWidth) {
    paginator.setAttribute("max-inline-size", columnWidth);
  }
  const gap = `${((100 * style.margin) / width).toFixed(4)}%`;
  if (paginator.getAttribute("gap") !== gap) paginator.setAttribute("gap", gap);
}

/**
 * What foliate-js's `relocate` event carries. `reason` says what moved the
 * Screen: "page" a turn, "navigation" a jump or opening, "anchor" a layout
 * going back to the Screen it showed, among others; scrolled mode sends null.
 */
interface FoliateRelocation {
  index: number;
  range: Range;
  reason?: unknown;
}

function isRelocation(detail: unknown): detail is FoliateRelocation {
  if (typeof detail !== "object" || detail === null) return false;
  if (!("index" in detail) || typeof detail.index !== "number") return false;
  if (!("range" in detail) || typeof detail.range !== "object" || detail.range === null)
    return false;
  // The Range belongs to the iframe's window, so `instanceof Range` would fail.
  return "cloneRange" in detail.range && "startContainer" in detail.range;
}

const DOCUMENT_TYPES = new Set(["application/xhtml+xml", "text/html"]);
const XHTML_NS = "http://www.w3.org/1999/xhtml";

/** foliate-js hands each resource to this listener before turning it into a blob URL. */
function lockDownContent(event: Event) {
  const detail = detailOf(event);
  if (!isTransformable(detail) || !DOCUMENT_TYPES.has(detail.type)) return;
  const type = detail.type === "text/html" ? "text/html" : "application/xhtml+xml";
  detail.data = Promise.resolve(detail.data).then((markup) =>
    typeof markup === "string" ? withContentPolicy({ markup, type }) : markup,
  );
}

interface Transformable {
  type: string;
  data: unknown;
}

function isTransformable(detail: unknown): detail is Transformable {
  return (
    typeof detail === "object" &&
    detail !== null &&
    "type" in detail &&
    typeof detail.type === "string" &&
    "data" in detail
  );
}

/**
 * A section's markup with BOOK_CONTENT_POLICY as the first thing in its head.
 * A section with no head gets one: that shifts its body's CFI step, so Pages
 * there can be off, but content must never load unchecked (fail closed).
 */
function withContentPolicy({
  markup,
  type,
}: {
  markup: string;
  type: "application/xhtml+xml" | "text/html";
}): string {
  const doc = new DOMParser().parseFromString(markup, type);
  const head = headOf(doc);
  const meta = doc.createElementNS(XHTML_NS, "meta");
  meta.setAttribute("http-equiv", "Content-Security-Policy");
  meta.setAttribute("content", BOOK_CONTENT_POLICY);
  head.prepend(meta);
  return new XMLSerializer().serializeToString(doc);
}
