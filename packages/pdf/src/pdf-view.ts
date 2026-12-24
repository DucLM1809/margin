import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import type { OpenedPdf } from "./open-pdf";

/** How a PDF Book looks: what of the Reading settings applies to fixed pages. */
export interface PdfStyle {
  /** Whether Pages are inverted, their images left as they are. */
  night: boolean;
  /** Whether a Page turn fades, or shows the next Screen at once. */
  fade: boolean;
}

/** A Screen the reader moved to. */
export interface PdfScreen {
  /** The first Page on it. */
  page: number;
  /** Turned to, jumped to, or laid out again with neither (opened, resized). */
  cause: "page-turn" | "jump" | "layout";
  /** Whether this is the Book's last Screen. */
  atEnd: boolean;
}

/** A PDF laid out in Screens inside a container element. */
export interface PdfView {
  next(): Promise<void>;
  prev(): Promise<void>;
  /** Show the Screen holding a Page. */
  goTo(page: number): Promise<void>;
  /** Show the Screen holding a Reading position saved elsewhere: a "layout", as nobody moved here. */
  follow(page: number): Promise<void>;
  setStyle(style: PdfStyle): void;
  /** Remove the PDF from the container and free what it holds. */
  destroy(): void;
}

export interface ViewPdfOptions {
  /** Element the PDF fills; its width decides between one Screen and a Spread. */
  container: HTMLElement;
  /** The Page to open at, or null for the first. */
  page: number | null;
  style: PdfStyle;
  /** Container width from which two Pages show as a Spread (px). */
  spreadMinWidth: number;
  /** Called each time the Screen changes. */
  onRelocate: (screen: PdfScreen) => void;
}

/** How long a Fade Page turn takes, out and back in (ms), as in an EPUB. */
const FADE_DURATION = 320;

/** The space each Page is fitted into (CSS px), and how many Pages a Screen or Spread holds. */
interface Fit {
  width: number;
  height: number;
  perScreen: 1 | 2;
}

/** One Page, drawn to fit. */
interface Sheet {
  element: HTMLElement;
  /** Settles once it is drawn, or can't be: then it stays blank. */
  ready: Promise<void>;
  setNight(night: boolean): void;
  release(): void;
}

export async function viewPdf({
  container,
  page: openAt,
  style: initialStyle,
  spreadMinWidth,
  onRelocate,
  opened,
  pdf,
}: ViewPdfOptions & { opened: OpenedPdf; pdf: PDFDocumentProxy }): Promise<PdfView> {
  const screen = document.createElement("div");
  screen.style.cssText = "position:absolute; inset:0; display:grid; overflow:hidden";
  container.append(screen);

  let style = initialStyle;
  let destroyed = false;
  let fit = fitIn({ container, spreadMinWidth });
  // The Page last turned or jumped to: the one a new layout keeps on the Screen.
  let anchor = 1;
  // The Screen showing and those beside it, drawn ahead so a Page turn needn't wait.
  let sheets = new Map<number, Sheet>();

  /** The Pages on the Screen holding a Page; a Spread has an odd one on its left. */
  const pagesWith = (page: number): number[] => {
    const first = page - ((page - 1) % fit.perScreen);
    return Array.from({ length: fit.perScreen }, (_, index) => first + index).filter(
      (number) => number >= 1 && number <= pdf.numPages,
    );
  };

  const sheetOf = (number: number): Sheet => {
    const known = sheets.get(number);
    if (known) return known;
    const sheet = drawSheet({ pdf, number, fit, night: style.night, failed: opened.failed });
    sheets.set(number, sheet);
    return sheet;
  };

  const drawn = (page: number) =>
    Promise.all(pagesWith(page).map((number) => sheetOf(number).ready));

  async function show({ page, cause }: { page: number; cause: PdfScreen["cause"] }): Promise<void> {
    anchor = Math.min(Math.max(page, 1), pdf.numPages);
    await drawn(anchor);
    if (destroyed) return;
    const shown = pagesWith(anchor);
    const [first = 1] = shown;
    screen.style.gridTemplateColumns = `repeat(${fit.perScreen}, minmax(0, 1fr))`;
    screen.replaceChildren(...shown.map((number) => sheetOf(number).element));
    onRelocate({ page: first, cause, atEnd: shown.includes(pdf.numPages) });
    const kept = new Set(
      [first, first + fit.perScreen, first - fit.perScreen].flatMap((near) => pagesWith(near)),
    );
    for (const [number, sheet] of sheets) {
      if (kept.has(number)) continue;
      sheets.delete(number);
      sheet.release();
    }
    for (const number of kept) sheetOf(number);
  }

  // One move at a time; a turn asked for during another waits, so a quick
  // second tap isn't lost, but holding a key can't pile up turns.
  let moves = Promise.resolve();
  let waiting = 0;
  const move = (go: () => Promise<void>): Promise<void> => {
    waiting++;
    moves = moves
      .then(() => (destroyed ? undefined : go()))
      .finally(() => {
        waiting--;
      });
    return moves;
  };

  const turn = (direction: 1 | -1): Promise<void> => {
    if (waiting >= 2) return moves;
    return move(async () => {
      const [first = 1] = pagesWith(anchor);
      const page = first + direction * fit.perScreen;
      if (page < 1 || page > pdf.numPages) return;
      const go = () => show({ page, cause: "page-turn" });
      if (!style.fade) return go();
      await drawn(page);
      await fadeAround({ screen, go });
    });
  };

  let laysOut = false;
  const resize = new ResizeObserver(() => {
    // One waiting layout takes the size as it is by then.
    if (laysOut) return;
    laysOut = true;
    void move(async () => {
      laysOut = false;
      const next = fitIn({ container, spreadMinWidth });
      if (next.width <= 0 || next.height <= 0) return;
      if (next.width === fit.width && next.height === fit.height) return;
      fit = next;
      const stale = sheets;
      sheets = new Map();
      await show({ page: anchor, cause: "layout" });
      for (const sheet of stale.values()) sheet.release();
    });
  });

  await show({ page: openAt ?? 1, cause: "layout" });
  resize.observe(container);

  return {
    next: () => turn(1),
    prev: () => turn(-1),
    goTo: (page) => move(() => show({ page, cause: "jump" })),
    follow: (page) => move(() => show({ page, cause: "layout" })),
    setStyle(next) {
      style = next;
      for (const sheet of sheets.values()) sheet.setNight(style.night);
    },
    destroy() {
      destroyed = true;
      resize.disconnect();
      for (const sheet of sheets.values()) sheet.release();
      screen.remove();
      void opened.close();
    },
  };
}

function fitIn({
  container,
  spreadMinWidth,
}: Pick<ViewPdfOptions, "container" | "spreadMinWidth">): Fit {
  const { clientWidth, clientHeight: height } = container;
  const perScreen = clientWidth >= spreadMinWidth ? 2 : 1;
  return { width: clientWidth / perScreen, height, perScreen };
}

function drawSheet({
  pdf,
  number,
  fit,
  night: initialNight,
  failed,
}: {
  pdf: PDFDocumentProxy;
  number: number;
  fit: Fit;
  night: boolean;
  failed: Promise<never>;
}): Sheet {
  const element = document.createElement("div");
  element.dataset["page"] = String(number);
  // The two Pages of a Spread meet in its middle.
  const side = fit.perScreen === 1 ? "center" : number % 2 === 1 ? "end" : "start";
  element.style.cssText = `position:relative; display:flex; align-items:center; justify-content:${side}; min-height:0`;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.flex = "none";
  // The Page's words, for screen readers.
  const words = document.createElement("p");
  words.style.cssText =
    "position:absolute; width:1px; height:1px; margin:0; overflow:hidden; clip-path:inset(50%); white-space:pre-wrap";
  element.append(canvas, words);

  let night = initialNight;
  let released = false;
  let rendering: RenderTask | null = null;
  let proxy: PDFPageProxy | null = null;
  // Set once it is drawn: where its images are, and whether it is inverted now.
  let picture: { images: Path2D; inverted: boolean } | null = null;

  const applyNight = () => {
    if (!picture || picture.inverted === night) return;
    picture.inverted = night;
    invert({ canvas, images: picture.images });
  };

  const draw = async () => {
    proxy = await pdf.getPage(number);
    if (released) return;
    const size = proxy.getViewport({ scale: 1 });
    const scale = Math.min(fit.width / size.width, fit.height / size.height);
    const viewport = proxy.getViewport({ scale: scale * window.devicePixelRatio });
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    canvas.style.width = `${size.width * scale}px`;
    canvas.style.height = `${size.height * scale}px`;
    rendering = proxy.render({ canvas, viewport, recordImages: true });
    await rendering.promise;
    picture = {
      images: imagesOn({ canvas, coordinates: proxy.imageCoordinates }),
      inverted: false,
    };
    applyNight();
    const { items } = await proxy.getTextContent();
    words.textContent = items
      .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
      .join("");
  };

  return {
    element,
    // One broken Page mustn't stop the reader: it stays blank.
    ready: Promise.race([draw(), failed]).catch(() => {}),
    setNight(next) {
      night = next;
      applyNight();
    },
    release() {
      released = true;
      rendering?.cancel();
      proxy?.cleanup();
      // Some browsers hold a canvas's memory long after it is dropped.
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

/** Turn a drawn Page's colours over, but for its images; doing it again undoes it. */
function invert({ canvas, images }: { canvas: HTMLCanvasElement; images: Path2D }): void {
  const context = canvas.getContext("2d");
  if (!context) return;
  context.save();
  context.resetTransform();
  context.globalAlpha = 1;
  context.globalCompositeOperation = "difference";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fill(images);
  context.restore();
}

/**
 * Where a Page's images are on its canvas, from what pdf.js recorded: three
 * corners of each (x and y as shares of the canvas), the first between the others.
 */
function imagesOn({
  canvas,
  coordinates,
}: {
  canvas: HTMLCanvasElement;
  coordinates: unknown;
}): Path2D {
  const images = new Path2D();
  if (!isNumbers(coordinates)) return images;
  for (let at = 0; at + 5 < coordinates.length; at += 6) {
    const corner = (index: number) => ({
      x: (coordinates[at + index] ?? 0) * canvas.width,
      y: (coordinates[at + index + 1] ?? 0) * canvas.height,
    });
    const [a, b, c] = [corner(0), corner(2), corner(4)];
    const d = { x: b.x + c.x - a.x, y: b.y + c.y - a.y };
    // All wound one way, or images that overlap would cancel out.
    const clockwise = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;
    const [second, last] = clockwise ? [b, c] : [c, b];
    images.moveTo(a.x, a.y);
    images.lineTo(second.x, second.y);
    images.lineTo(d.x, d.y);
    images.lineTo(last.x, last.y);
    images.closePath();
  }
  return images;
}

function isNumbers(value: unknown): value is ArrayLike<number> {
  return ArrayBuffer.isView(value) && "length" in value && typeof value.length === "number";
}

/** Fade the Screen out, turn, and fade the new Screen in; settles once the turn is done. */
async function fadeAround({
  screen,
  go,
}: {
  screen: HTMLElement;
  go: () => Promise<void>;
}): Promise<void> {
  const duration = FADE_DURATION / 2;
  const out = screen.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration,
    easing: "ease-in",
    fill: "forwards",
  });
  try {
    await out.finished;
    await go();
  } finally {
    screen.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing: "ease-out" });
    out.cancel();
  }
}
