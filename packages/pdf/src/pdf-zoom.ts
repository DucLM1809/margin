/** Somewhere in the window, or how far to move in it (CSS px). */
interface Point {
  x: number;
  y: number;
}

/** Zoom of the Screen showing: it returns to fit when another Screen shows. */
export interface PdfZoom {
  /** Whether the Pages are larger than fitted. */
  readonly zoomed: boolean;
  /** Zoom by a factor, keeping what is under a point (the middle of the Screen when null) there. */
  by(change: { factor: number; at: Point | null }): void;
  /** Move the Pages, no further than their edges; false when they can't move that way. */
  pan(by: Point): boolean;
  /** Back to fit. */
  reset(): void;
}

/** Largest zoom, as a multiple of the fitted size. */
const MAX_ZOOM = 4;
/** Closer to the fitted size than this is the fitted size. */
const FIT_BELOW = 1.01;

/** One direction of the Screen, before zoom (CSS px): where its Pages start, their size, and its own. */
interface Axis {
  start: number;
  size: number;
  view: number;
}

/** The zoom of the Pages in `screen`, which fills `frame`; `onChange` follows every change of it. */
export function createZoom({
  frame,
  screen,
  onChange,
}: {
  frame: HTMLElement;
  screen: HTMLElement;
  onChange: () => void;
}): PdfZoom & {
  readonly scale: number;
  /** Lay the zoom out again, after the Screen changed size. */
  relayout(): void;
} {
  screen.style.transformOrigin = "0 0";
  let scale = 1;
  let offset: Point = { x: 0, y: 0 };
  // What of the Pages is in the middle of the Screen (shares of their box), kept when it changes size.
  let middle: Point = { x: 0.5, y: 0.5 };

  const place = (next: { scale: number; offset: Point }) => {
    const { x, y } = axesOf({ frame, screen });
    scale = next.scale;
    offset = {
      x: clampOffset({ axis: x, scale, offset: next.offset.x }),
      y: clampOffset({ axis: y, scale, offset: next.offset.y }),
    };
    middle = {
      x: ((x.view / 2 - offset.x) / scale - x.start) / x.size,
      y: ((y.view / 2 - offset.y) / scale - y.start) / y.size,
    };
    screen.style.transform =
      scale === 1 ? "" : `translate(${offset.x}px, ${offset.y}px) scale(${scale})`;
    onChange();
  };

  return {
    get zoomed() {
      return scale > 1;
    },
    get scale() {
      return scale;
    },
    by({ factor, at }) {
      const wanted = Math.min(scale * factor, MAX_ZOOM);
      const next = wanted < FIT_BELOW ? 1 : wanted;
      const { left, top, width, height } = frame.getBoundingClientRect();
      const fixed = at ? { x: at.x - left, y: at.y - top } : { x: width / 2, y: height / 2 };
      const grown = next / scale;
      place({
        scale: next,
        offset: {
          x: fixed.x - (fixed.x - offset.x) * grown,
          y: fixed.y - (fixed.y - offset.y) * grown,
        },
      });
    },
    pan(by) {
      if (scale === 1) return false;
      const before = offset;
      place({ scale, offset: { x: before.x + by.x, y: before.y + by.y } });
      // Less than a pixel is rounding at an edge.
      return Math.hypot(offset.x - before.x, offset.y - before.y) >= 1;
    },
    reset: () => place({ scale: 1, offset: { x: 0, y: 0 } }),
    relayout() {
      const { x, y } = axesOf({ frame, screen });
      place({
        scale,
        offset: {
          x: x.view / 2 - scale * (x.start + middle.x * x.size),
          y: y.view / 2 - scale * (y.start + middle.y * y.size),
        },
      });
    },
  };
}

/** Where the Pages showing are on the Screen, as laid out: transforms don't count. */
function axesOf({ frame, screen }: { frame: HTMLElement; screen: HTMLElement }): {
  x: Axis;
  y: Axis;
} {
  const pages = [...screen.querySelectorAll("canvas")].map((canvas) => {
    const slot = canvas.offsetParent;
    const [left, top] = slot instanceof HTMLElement ? [slot.offsetLeft, slot.offsetTop] : [0, 0];
    return {
      left: left + canvas.offsetLeft,
      top: top + canvas.offsetTop,
      right: left + canvas.offsetLeft + canvas.offsetWidth,
      bottom: top + canvas.offsetTop + canvas.offsetHeight,
    };
  });
  const left = Math.min(...pages.map((page) => page.left));
  const top = Math.min(...pages.map((page) => page.top));
  return {
    x: {
      start: left,
      size: Math.max(...pages.map((page) => page.right)) - left,
      view: frame.clientWidth,
    },
    y: {
      start: top,
      size: Math.max(...pages.map((page) => page.bottom)) - top,
      view: frame.clientHeight,
    },
  };
}

/**
 * Pages larger than the Screen always cover it; smaller ones stay where they
 * are, moved only as far as it takes to show them whole.
 */
function clampOffset({
  axis: { start, size, view },
  scale,
  offset,
}: {
  axis: Axis;
  scale: number;
  offset: number;
}): number {
  const startsAtEdge = -scale * start;
  const endsAtEdge = view - scale * (start + size);
  if (endsAtEdge < startsAtEdge) return Math.min(Math.max(offset, endsAtEdge), startsAtEdge);
  const inPlace = (start + size / 2) * (1 - scale);
  return Math.min(Math.max(inPlace, startsAtEdge), endsAtEdge);
}
