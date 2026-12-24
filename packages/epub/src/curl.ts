import type { Section } from "foliate-js/epub.js";
import type { Paginator } from "foliate-js/paginator.js";
import type { Point } from "./overlay";

// The Curl Page turn (#164): the Screen before is cut off along a fold, over a
// second copy of the Book (a twin) already showing the Screen after. The Book's
// text stays live DOM; a canvas over it draws only the paper's back and the
// shadows. Twins run no script and take no input (ADR-0003, ADR-0004).

const CURL_DURATION = 380;

const REST_BEFORE_PREPARING = 100;

const LONGEST_WAIT_FOR_IDLE = 200;

export type TurnDirection = "forward" | "back";

export interface CurlLook {
  /** A new array each time it changes: twins compare it by identity. */
  css: [before: string, after: string];
  paper: string;
  tone: "light" | "dark";
}

export interface Curl {
  /** False, having done nothing, when the Screen turned to isn't ready to show. */
  turn(turn: { direction: TurnDirection; go: () => Promise<void> }): Promise<boolean>;
  /** Ends the animation under way; its Page turn still happens. */
  hurry(): void;
  prepare(): void;
  twins(): readonly Paginator[];
  destroy(): void;
}

/** A Screen (or Spread), as foliate-js finds one: its section, and how far into it, from 0 to 1. */
interface Spot {
  index: number;
  anchor: number;
}

interface Twin {
  paginator: Paginator;
  laidOutWith: CurlLook["css"] | null;
}

interface Turning {
  kind: "turning";
  hurried: boolean;
  /** Shows the page turned right over and ends the animation, while it plays. */
  land: (() => void) | null;
}

type State = { kind: "resting" } | { kind: "preparing"; outdated: boolean } | Turning;

export function createCurl({
  container,
  book,
  sections,
  look,
  fit,
  onOverlayer,
}: {
  container: HTMLElement;
  book: Paginator;
  sections: Section[];
  look: () => CurlLook;
  fit: (paginator: Paginator) => void;
  onOverlayer: (event: Event) => void;
}): Curl {
  let twins: Twin[] = [];
  let lastDirection: TurnDirection = "forward";
  let state: State = { kind: "resting" };
  let destroyed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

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
    return { paginator, laidOutWith: null };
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

  const spotAt = (index: number, anchor: number): Spot => ({ index, anchor });

  const spots = () => {
    const index = book.getContents()[0]?.index;
    // Before its first section, foliate-js throws when asked for its pages.
    if (index === undefined) return null;
    // foliate-js adds an empty Screen at each end of a section.
    const count = book.pages - 2;
    if (count < 1) return null;
    const current = Math.min(Math.max(book.page, 1), count);
    const inSection = (to: number) => spotAt(index, count > 1 ? (to - 1) / (count - 1) : 0);
    const after = nextSection(index, 1);
    const before = nextSection(index, -1);
    return {
      here: inSection(current),
      forward: current < count ? inSection(current + 1) : after === null ? null : spotAt(after, 0),
      back: current > 1 ? inSection(current - 1) : before === null ? null : spotAt(before, 1),
    };
  };

  const screensFor = (direction: TurnDirection) => {
    const around = spots();
    const target = around?.[direction];
    if (!around || !target) return null;
    // The leaf's back is the left Screen of the later of the two Spreads.
    const leafBack = direction === "forward" ? target : around.here;
    return { target, leafBack: book.columnCount > 1 ? leafBack : null };
  };

  const isReady = (twin: Twin, { index }: Spot) =>
    twin.laidOutWith === look().css &&
    twin.paginator.getContents()[0]?.index === index &&
    twin.paginator.columnCount === book.columnCount &&
    (index !== book.getContents()[0]?.index || twin.paginator.pages === book.pages);

  const layOut = async (twin: Twin, spot: Spot) => {
    const { css } = look();
    if (twin.laidOutWith !== css) twin.paginator.setStyles(css);
    fit(twin.paginator);
    // foliate-js can't be measured for the first time while a section loads: let that pass.
    if (twin.laidOutWith === null) await twoFrames();
    if (destroyed) return;
    await twin.paginator.goTo(spot);
    // A face still loading changes how many Screens the section takes.
    await twin.paginator.getContents()[0]?.doc.fonts.ready;
    twin.laidOutWith = css;
  };

  const prepareNow = async () => {
    // A turn prepares again when it ends.
    if (state.kind === "turning" || destroyed) return;
    if (state.kind === "preparing") {
      state.outdated = true;
      return;
    }
    const screens = screensFor(lastDirection) ?? screensFor("back") ?? screensFor("forward");
    if (!screens || !canCurl(book)) return;
    const preparing: State = { kind: "preparing", outdated: false };
    state = preparing;
    try {
      const wanted = screens.leafBack ? [screens.target, screens.leafBack] : [screens.target];
      while (twins.length > wanted.length) {
        const extra = twins.pop();
        if (extra) discard(extra);
      }
      while (twins.length < wanted.length) twins.push(makeTwin());
      for (const [i, spot] of wanted.entries()) {
        const twin = twins[i];
        if (twin && !isReady(twin, spot)) await layOut(twin, spot);
      }
    } catch {
      // Not ready: turns fade until a later Screen's twins are.
    } finally {
      state = { kind: "resting" };
    }
    if (preparing.outdated) prepare();
  };

  const prepare = () => {
    clearTimeout(timer);
    if (destroyed) return;
    timer = setTimeout(() => {
      // Safari has no idle callback.
      if ("requestIdleCallback" in window) {
        requestIdleCallback(() => void prepareNow(), { timeout: LONGEST_WAIT_FOR_IDLE });
      } else void prepareNow();
    }, REST_BEFORE_PREPARING);
  };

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

  const animate = ({
    turning,
    direction,
    target,
    leaf,
    pen,
  }: {
    turning: Turning;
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
      const land = () => {
        turning.land = null;
        // The Book may take a while to follow: meanwhile the page lies flat, not half turned.
        draw(1);
        resolve();
      };
      let started: number | null = null;
      const step = (now: number) => {
        if (turning.land === null) return;
        started ??= now;
        const elapsed = (now - started) / CURL_DURATION;
        if (elapsed >= 1) return land();
        draw(easeInOut(elapsed));
        requestAnimationFrame(step);
      };
      turning.land = land;
      draw(0);
      target.style.visibility = "visible";
      if (leaf) leaf.style.visibility = "visible";
      container.append(canvas);
      requestAnimationFrame(step);
    });

  const hurry = () => {
    if (state.kind !== "turning") return;
    state.hurried = true;
    state.land?.();
  };
  // A hidden page gets no more frames, and may be closed without notice.
  const hurryWhenHidden = () => {
    if (document.hidden) hurry();
  };
  document.addEventListener("visibilitychange", hurryWhenHidden);

  return {
    async turn({ direction, go }) {
      const pen = canvas.getContext("2d");
      const screens = screensFor(direction);
      const [first, second] = twins;
      lastDirection = direction;
      if (state.kind !== "resting" || document.hidden || !pen || !screens || !canCurl(book)) {
        return false;
      }
      const { target, leafBack } = screens;
      if (!first || !isReady(first, target)) return false;
      if (leafBack && !(second && isReady(second, leafBack))) return false;
      const leaf = leafBack ? (second?.paginator ?? null) : null;
      const turning: Turning = { kind: "turning", hurried: false, land: null };
      state = turning;
      try {
        await first.paginator.goTo(target);
        if (leaf && leafBack) await leaf.goTo(leafBack);
        if (!turning.hurried) {
          await animate({ turning, direction, target: first.paginator, leaf, pen });
        }
        await go();
      } finally {
        state = { kind: "resting" };
        clear();
        prepare();
      }
      return true;
    },
    hurry,
    prepare,
    twins: () => twins.map(({ paginator }) => paginator),
    destroy() {
      destroyed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hurryWhenHidden);
      hurry();
      clear();
      for (const twin of twins) discard(twin);
      twins = [];
      container.style.isolation = "";
      container.style.overflow = "";
    },
  };
}

// shortcut: other Books fade instead, upgrade when Margin turns right-to-left Books the other way.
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

interface Fold {
  /** Unit vector towards the part of the page turned over; the fold lies `offset` along it. */
  normal: Point;
  offset: number;
  pulled: number;
  kept: Point[];
  uncovered: Point[];
  flap: Point[];
  leafClip: Point[];
  leafTransform: string;
}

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
  const pulled = Math.hypot(grabbed.x - held.x, grabbed.y - held.y);
  // The fold runs halfway between where the page was grabbed and where it is held.
  const normal =
    pulled > 0
      ? { x: (grabbed.x - held.x) / pulled, y: (grabbed.y - held.y) / pulled }
      : { x: 1, y: 0 };
  const offset =
    pulled > 0 ? (normal.x * (grabbed.x + held.x) + normal.y * (grabbed.y + held.y)) / 2 : width;
  const leaf = page.map(({ x, y }) => ({ x: Math.max(x, spine), y }));
  const uncovered = cut({ shape: leaf, normal, offset, side: 1 });
  const mirrored = ({ x, y }: Point): Point => {
    const past = 2 * (x * normal.x + y * normal.y - offset);
    return { x: x - past * normal.x, y: y - past * normal.y };
  };
  // The leaf's back is flipped over the Spread's middle, then mirrored in the fold.
  const [a, b, d] = [1 - 2 * normal.x ** 2, -2 * normal.x * normal.y, 1 - 2 * normal.y ** 2];
  const shift = {
    x: a * width + 2 * offset * normal.x,
    y: b * width + 2 * offset * normal.y,
  };
  return {
    normal,
    offset,
    pulled,
    kept: cut({ shape: page, normal, offset, side: -1 }),
    uncovered,
    flap: uncovered.map(mirrored),
    leafClip: uncovered.map(({ x, y }) => ({ x: width - x, y })),
    leafTransform: `matrix(${[-a, -b, b, d, shift.x, shift.y].map((n) => n.toFixed(5)).join(",")})`,
  };
}

function cut({
  shape,
  normal,
  offset,
  side,
}: {
  shape: Point[];
  normal: Point;
  offset: number;
  /** The part past the line (1), or short of it (-1). */
  side: 1 | -1;
}): Point[] {
  const past = ({ x, y }: Point) => (x * normal.x + y * normal.y - offset) * side;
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

function drawPaper({
  pen,
  fold: { normal, offset, pulled, uncovered, flap },
  size: { width, height },
  paper,
  tone,
  shade,
}: {
  pen: CanvasRenderingContext2D;
  fold: Fold;
  size: Size;
  /** Null where a leaf shows the Book on the paper's back. */
  paper: string | null;
  tone: CurlLook["tone"];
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
  const fromFold = (reach: number, stops: readonly (readonly [at: number, colour: string])[]) => {
    const gradient = pen.createLinearGradient(
      normal.x * offset,
      normal.y * offset,
      normal.x * (offset + reach),
      normal.y * (offset + reach),
    );
    for (const [at, colour] of stops) gradient.addColorStop(at, colour);
    return gradient;
  };
  const dark = tone === "dark";
  const reach = Math.min(pulled / 2, 60);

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
