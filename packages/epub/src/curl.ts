import type { EPUB, Section } from "foliate-js/epub.js";
import type { Paginator } from "foliate-js/paginator.js";
import type { Point } from "./overlay";

// The Curl Page turn (#164): the Screen before is cut off along a fold, over a
// second copy of the Book (a twin) already showing the Screen after. The Book's
// text stays live DOM; a canvas over it draws only the paper's back and the
// shadows. Twins run no script and take no input (ADR-0003, ADR-0004).

/** How long an animated curl takes (ms). */
const CURL_DURATION = 380;

/** How long the reader rests on a Screen before the twins are made ready for the next (ms). */
const PREPARE_DELAY = 100;

export type TurnDirection = "forward" | "back";

/** How the twins must look: as the Book itself does. */
export interface CurlLook {
  /** The stylesheets around each section's own CSS. A new array each time they change. */
  css: [before: string, after: string];
  /** CSS colour of the page. */
  paper: string;
  tone: "light" | "dark";
}

export interface Curl {
  /**
   * Turn with a curl: `go` makes the Page turn itself, once the curl covers
   * it. False, having done nothing, when the next Screen isn't ready to show.
   */
  turn(turn: { direction: TurnDirection; go: () => Promise<void> }): Promise<boolean>;
  /** End a curl under way at once; its Page turn still happens. */
  finish(): void;
  /** Make the twins ready for the next Page turn, once the reader rests. */
  prepare(): void;
  /** The paginators showing copies of the Book. */
  twins(): readonly Paginator[];
  destroy(): void;
}

/** A Screen, as foliate-js finds one: its section, and how far into its Screens it lies (0 to 1). */
interface Spot {
  index: number;
  anchor: number;
}

interface Twin {
  paginator: Paginator;
  /** The stylesheets it was last laid out with. */
  css: CurlLook["css"] | null;
}

export function createCurl({
  container,
  book,
  sections,
  look,
  fit,
  onOverlayer,
}: {
  container: HTMLElement;
  /** The paginator holding the Book. */
  book: Paginator;
  sections: Section[];
  look: () => CurlLook;
  /** Lay a paginator out as the Book is: its columns and margins. */
  fit: (paginator: Paginator) => void;
  /** Handles a twin's `create-overlayer` event. */
  onOverlayer: (event: Event) => void;
}): Curl {
  let twins: Twin[] = [];
  let lastDirection: TurnDirection = "forward";
  let preparing = false;
  /** Whether the Book moved or changed its look while the twins were being made ready. */
  let outdated = false;
  let turning = false;
  let destroyed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let endAnimation: (() => void) | null = null;
  let hurried = false;

  const canvas = document.createElement("canvas");
  canvas.dataset["pageCurl"] = "";
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    zIndex: "4",
    pointerEvents: "none",
  });
  // The layers stack among themselves, under everything the app lays over the Book.
  container.style.isolation = "isolate";
  // A leaf tilting as it turns never shows past the page's edges.
  container.style.overflow = "hidden";

  const makeTwin = (): Twin => {
    const paginator = document.createElement("foliate-paginator");
    paginator.dataset["curlTwin"] = "";
    paginator.setAttribute("aria-hidden", "true");
    paginator.inert = true;
    paginator.setAttribute("margin", book.getAttribute("margin") ?? "");
    Object.assign(paginator.style, {
      position: "absolute",
      inset: "0",
      visibility: "hidden",
      pointerEvents: "none",
      transformOrigin: "0 0",
    });
    fit(paginator);
    paginator.addEventListener("create-overlayer", onOverlayer);
    container.append(paginator);
    paginator.open({ sections });
    return { paginator, css: null };
  };

  const discard = ({ paginator }: Twin) => {
    // foliate-js can't destroy a paginator that never showed a section.
    if (paginator.getContents().length > 0) paginator.destroy();
    paginator.remove();
  };

  const nextSection = (index: number, step: 1 | -1) => {
    for (let at = index + step; at >= 0 && at < sections.length; at += step) {
      if (sections[at]?.linear !== "no") return at;
    }
    return null;
  };

  /** The Screen the Book shows, and those a turn each way would show. */
  const spots = () => {
    const index = book.getContents()[0]?.index;
    // foliate-js adds an empty Screen at each end of a section.
    const count = book.pages - 2;
    if (index === undefined || count < 1) return null;
    const page = Math.min(Math.max(book.page, 1), count);
    const inSection = (to: number): Spot => ({
      index,
      anchor: count > 1 ? (to - 1) / (count - 1) : 0,
    });
    const after = nextSection(index, 1);
    const before = nextSection(index, -1);
    return {
      here: inSection(page),
      forward: page < count ? inSection(page + 1) : after === null ? null : at(after, 0),
      back: page > 1 ? inSection(page - 1) : before === null ? null : at(before, 1),
    };
  };
  const at = (index: number, anchor: number): Spot => ({ index, anchor });

  /** The Screen each twin must show for a turn: the one turned to, and in a Spread the leaf's back. */
  const screensFor = (direction: TurnDirection) => {
    const around = spots();
    const target = around?.[direction];
    if (!around || !target) return null;
    // The leaf's back is the left Screen of the later of the two Spreads.
    const leafBack = direction === "forward" ? target : around.here;
    return book.columnCount > 1 ? [target, leafBack] : [target];
  };

  /** Whether a twin can show a Screen at once: its section is loaded and laid out as the Book's is. */
  const isReady = (twin: Twin | undefined, { index }: Spot): twin is Twin =>
    twin !== undefined &&
    twin.css === look().css &&
    twin.paginator.getContents()[0]?.index === index &&
    twin.paginator.columnCount === book.columnCount &&
    (index !== book.getContents()[0]?.index || twin.paginator.pages === book.pages);

  const layOut = async (twin: Twin, spot: Spot) => {
    const { css } = look();
    if (twin.css !== css) twin.paginator.setStyles(css);
    fit(twin.paginator);
    // foliate-js can't be measured for the first time while a section loads: let that pass.
    if (twin.css === null) await twoFrames();
    if (destroyed) return;
    await twin.paginator.goTo(spot);
    // A face still loading changes how many Screens the section takes.
    await twin.paginator.getContents()[0]?.doc.fonts.ready;
    twin.css = css;
  };

  const prepareNow = async () => {
    // A turn prepares again when it ends.
    if (turning || destroyed) return;
    if (preparing) {
      outdated = true;
      return;
    }
    const screens = screensFor(lastDirection) ?? screensFor("back") ?? screensFor("forward");
    if (!screens || !canCurl(book)) return;
    preparing = true;
    outdated = false;
    try {
      while (twins.length > screens.length) {
        const extra = twins.pop();
        if (extra) discard(extra);
      }
      while (twins.length < screens.length) twins.push(makeTwin());
      for (const [i, spot] of screens.entries()) {
        const twin = twins[i];
        if (twin && !isReady(twin, spot)) await layOut(twin, spot);
      }
    } catch {
      // Not ready: turns fade until a later Screen's twins are.
    } finally {
      preparing = false;
    }
    if (outdated) prepare();
  };

  const prepare = () => {
    clearTimeout(timer);
    if (!destroyed) timer = setTimeout(() => void prepareNow(), PREPARE_DELAY);
  };

  /** Put every layer back as it is between turns. */
  const clear = () => {
    canvas.remove();
    Object.assign(book.style, { zIndex: "", clipPath: "", background: "" });
    for (const { paginator } of twins) {
      Object.assign(paginator.style, {
        visibility: "hidden",
        zIndex: "",
        clipPath: "",
        transform: "",
      });
    }
  };

  /** Play the curl from the Screen showing to the next, until it ends or is hurried. */
  const animate = ({
    direction,
    target,
    leaf,
    pen,
  }: {
    direction: TurnDirection;
    target: Paginator;
    leaf: Paginator | null;
    pen: CanvasRenderingContext2D;
  }) =>
    new Promise<void>((resolve) => {
      const { paper, tone } = look();
      // Going back is the turn that led here, played in reverse.
      const [before, after] = direction === "forward" ? [book, target] : [target, book];
      Object.assign(after.style, { zIndex: "1", background: paper });
      Object.assign(before.style, { zIndex: "2", background: paper });
      if (leaf) Object.assign(leaf.style, { zIndex: "3", background: paper });
      const draw = (progress: number) => {
        const size = { width: container.clientWidth, height: container.clientHeight };
        const turned = direction === "forward" ? progress : 1 - progress;
        const fold = foldAt({
          progress: turned,
          size,
          spine: leaf ? size.width / 2 : 0,
        });
        before.style.clipPath = polygonCss(fold.kept);
        if (leaf) {
          leaf.style.clipPath = polygonCss(fold.leafClip);
          leaf.style.transform = fold.leafTransform;
        }
        // The shading goes as the page lies down, so nothing jumps when the curl ends.
        const shade = Math.min(1, (1 - turned) * 5);
        drawPaper({ pen, fold, size, paper: leaf ? null : paper, tone, shade });
      };
      let started: number | null = null;
      const step = (now: number) => {
        if (endAnimation !== resolve) return;
        started ??= now;
        const elapsed = (now - started) / CURL_DURATION;
        if (elapsed >= 1) return resolve();
        draw(easeInOut(elapsed));
        requestAnimationFrame(step);
      };
      endAnimation = resolve;
      if (hurried) return resolve();
      draw(0);
      target.style.visibility = "visible";
      if (leaf) leaf.style.visibility = "visible";
      container.append(canvas);
      requestAnimationFrame(step);
    });

  return {
    async turn({ direction, go }) {
      const pen = canvas.getContext("2d");
      const screens = screensFor(direction);
      const [target, leafBack] = screens ?? [];
      const [first, second] = twins;
      lastDirection = direction;
      if (preparing || turning || document.hidden || !pen || !target || !canCurl(book))
        return false;
      if (!isReady(first, target)) return false;
      const leaf = leafBack && isReady(second, leafBack) ? second.paginator : null;
      if (leafBack && !leaf) return false;
      turning = true;
      hurried = false;
      try {
        await first.paginator.goTo(target);
        if (leaf && leafBack) await leaf.goTo(leafBack);
        await animate({ direction, target: first.paginator, leaf, pen });
        await go();
      } finally {
        endAnimation = null;
        turning = false;
        clear();
        prepare();
      }
      return true;
    },
    finish() {
      hurried = true;
      endAnimation?.();
    },
    prepare,
    twins: () => twins.map(({ paginator }) => paginator),
    destroy() {
      destroyed = true;
      clearTimeout(timer);
      hurried = true;
      endAnimation?.();
      clear();
      for (const twin of twins) discard(twin);
      twins = [];
      container.style.isolation = "";
      container.style.overflow = "";
    },
  };
}

/**
 * Whether the section showing reads left to right in horizontal lines.
 * shortcut: other Books fade instead, upgrade when Margin turns right-to-left Books the other way.
 */
function canCurl(book: Paginator): boolean {
  const doc = book.getContents()[0]?.doc;
  const view = doc?.defaultView;
  if (!doc || !view || book.getAttribute("dir") === "rtl") return false;
  return view.getComputedStyle(doc.body).writingMode === "horizontal-tb";
}

/** Resolves once the browser has laid out and observed what was just added. */
const twoFrames = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

interface Size {
  width: number;
  height: number;
}

/** The page folded over itself along a line, in px from the container's top left corner. */
interface Fold {
  /** Unit vector across the fold, towards the part of the page turned over. */
  across: Point;
  /** Where the fold lies along `across`. */
  offset: number;
  /** How far the grabbed point has moved: the wider, the softer the shadows. */
  lift: number;
  /** What is left of the Screen before. */
  kept: Point[];
  /** Where the page turned over was, now showing the Screen after. */
  uncovered: Point[];
  /** Where the page turned over lies now, its back up. */
  flap: Point[];
  /** The part of the leaf's back to show, in its own px, and the transform laying it on the flap. */
  leafClip: Point[];
  leafTransform: string;
}

/**
 * The fold at a point (0 to 1) of a forward turn. The page is held near the
 * lower right edge and taken over the spine: the container's left edge, or
 * its middle in a Spread.
 */
function foldAt({
  progress,
  size: { width, height },
  spine,
}: {
  progress: number;
  size: Size;
  spine: number;
}): Fold {
  const grabbed = { x: width, y: height * 0.8 };
  let held = {
    x: width - progress * 2 * (width - spine),
    // A leaf in a Spread is held flatter: tilted, its corners would leave the page.
    y: grabbed.y - Math.sin(progress * Math.PI) * height * (spine > 0 ? 0.05 : 0.15),
  };
  // Bound at the spine, the page can't be held further from either of its ends than it reaches.
  for (const end of [
    { x: spine, y: 0 },
    { x: spine, y: height },
  ]) {
    const reach = Math.hypot(grabbed.x - end.x, grabbed.y - end.y);
    const stretch = Math.hypot(held.x - end.x, held.y - end.y);
    if (stretch > reach) {
      const scale = reach / stretch;
      held = { x: end.x + (held.x - end.x) * scale, y: end.y + (held.y - end.y) * scale };
    }
  }
  const page = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
  const lift = Math.hypot(grabbed.x - held.x, grabbed.y - held.y);
  // The fold runs halfway between where the page was grabbed and where it is held.
  const across =
    lift > 0 ? { x: (grabbed.x - held.x) / lift, y: (grabbed.y - held.y) / lift } : { x: 1, y: 0 };
  const offset =
    lift > 0 ? (across.x * (grabbed.x + held.x) + across.y * (grabbed.y + held.y)) / 2 : width;
  const leaf = page.map(({ x, y }) => ({ x: Math.max(x, spine), y }));
  const uncovered = cut({ shape: leaf, across, offset, side: 1 });
  const mirrored = ({ x, y }: Point): Point => {
    const past = 2 * (x * across.x + y * across.y - offset);
    return { x: x - past * across.x, y: y - past * across.y };
  };
  // The leaf's back is printed on the page's other side: flipped over the
  // Spread's middle, then mirrored in the fold.
  const [a, b, d] = [1 - 2 * across.x ** 2, -2 * across.x * across.y, 1 - 2 * across.y ** 2];
  const shift = {
    x: a * width + 2 * offset * across.x,
    y: b * width + 2 * offset * across.y,
  };
  return {
    across,
    offset,
    lift,
    kept: cut({ shape: page, across, offset, side: -1 }),
    uncovered,
    flap: uncovered.map(mirrored),
    leafClip: uncovered.map(({ x, y }) => ({ x: width - x, y })),
    leafTransform: `matrix(${[-a, -b, b, d, shift.x, shift.y].map((n) => n.toFixed(5)).join(",")})`,
  };
}

/** The part of a convex shape on one side of a line: past `offset` along `across` (1), or short of it (-1). */
function cut({
  shape,
  across,
  offset,
  side,
}: {
  shape: Point[];
  across: Point;
  offset: number;
  side: 1 | -1;
}): Point[] {
  const past = ({ x, y }: Point) => (x * across.x + y * across.y - offset) * side;
  return shape.flatMap((from, i) => {
    const to = shape[(i + 1) % shape.length] ?? from;
    const [start, end] = [past(from), past(to)];
    const points = start >= 0 ? [from] : [];
    if (start * end < 0) {
      const share = start / (start - end);
      points.push({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });
    }
    return points;
  });
}

/** A shape as a CSS clip-path; one with no area hides everything. */
function polygonCss(shape: Point[]): string {
  const points = shape.length > 2 ? shape : [{ x: 0, y: 0 }];
  return `polygon(${points.map(({ x, y }) => `${x.toFixed(2)}px ${y.toFixed(2)}px`).join(",")})`;
}

/**
 * Draw what the curl adds to the Screens: the shadow on the Screen after, the
 * paper's back (null where a leaf shows the Book there) and the fold's shading.
 */
function drawPaper({
  pen,
  fold: { across, offset, lift, uncovered, flap },
  size: { width, height },
  paper,
  tone,
  shade,
}: {
  pen: CanvasRenderingContext2D;
  fold: Fold;
  size: Size;
  paper: string | null;
  tone: CurlLook["tone"];
  /** How strong the shading is, from 0 (none) to 1. */
  shade: number;
}) {
  const { canvas } = pen;
  // Finer than 2 dots a pixel, the soft shading looks the same and costs a phone frames.
  const scale = Math.min(window.devicePixelRatio, 2);
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  pen.setTransform(scale, 0, 0, scale, 0, 0);
  pen.clearRect(0, 0, width, height);
  if (flap.length < 3) return;

  const trace = (shape: Point[]) => {
    pen.beginPath();
    for (const { x, y } of shape) pen.lineTo(x, y);
    pen.closePath();
  };
  /** Colours from the fold outwards: `reach` px towards the uncovered part, or away from it below 0. */
  const fromFold = (reach: number, stops: readonly (readonly [at: number, colour: string])[]) => {
    const gradient = pen.createLinearGradient(
      across.x * offset,
      across.y * offset,
      across.x * (offset + reach),
      across.y * (offset + reach),
    );
    for (const [at, colour] of stops) gradient.addColorStop(at, colour);
    return gradient;
  };
  const dark = tone === "dark";
  const reach = Math.min(lift / 2, 60);

  pen.globalAlpha = shade;
  trace(uncovered);
  pen.fillStyle = fromFold(reach * 0.7, [
    [0, `rgba(0,0,0,${dark ? 0.55 : 0.3})`],
    [1, "rgba(0,0,0,0)"],
  ]);
  pen.fill();

  trace(flap);
  if (paper !== null) {
    pen.save();
    pen.globalAlpha = 1;
    // The paper's shadow, as widening strokes: a canvas blur this large drops frames on phones.
    pen.strokeStyle = `rgba(0,0,0,${dark ? 0.14 : 0.05})`;
    for (let spread = 6; spread <= 24; spread += 6) {
      pen.lineWidth = spread;
      pen.stroke();
    }
    pen.fillStyle = paper;
    pen.fill();
    pen.restore();
  }
  pen.fillStyle = fromFold(
    -reach,
    dark
      ? [
          [0, "rgba(0,0,0,0.35)"],
          [0.25, "rgba(255,255,255,0.1)"],
          [1, "rgba(255,255,255,0.04)"],
        ]
      : [
          [0, "rgba(0,0,0,0.22)"],
          [0.25, "rgba(255,255,255,0.35)"],
          [0.6, "rgba(0,0,0,0.05)"],
          [1, "rgba(0,0,0,0.03)"],
        ],
  );
  pen.fill();
}

/**
 * A Book's sections for several paginators to show at once: each stays loaded
 * until the last one showing it lets it go. foliate-js counts only some of
 * those loads itself, and would take a section's images away early.
 */
export function sharedSections({ sections }: Pick<EPUB, "sections">): Section[] {
  return sections.map((section) => {
    let users = 0;
    let loaded: Promise<string> | null = null;
    const release = () => {
      if (users === 0 || --users > 0) return;
      loaded = null;
      section.unload();
    };
    return {
      id: section.id,
      cfi: section.cfi,
      ...(section.linear === undefined ? {} : { linear: section.linear }),
      createDocument: () => section.createDocument(),
      load() {
        users++;
        loaded ??= section.load();
        return loaded.catch((error: unknown) => {
          release();
          throw error;
        });
      },
      unload: release,
    };
  });
}
