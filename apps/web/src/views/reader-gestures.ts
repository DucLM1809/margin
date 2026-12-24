import type { HeldPage, HighlightHit, Point, TextSelection, TurnDirection } from "@margin/epub";
import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";
import type { ReadingView } from "../show-reading";

/** Shortest horizontal touch drag that counts as a swipe (px). */
const SWIPE_MIN_DISTANCE = 40;
/** How far a mouse moves with its button held before it is selecting, not clicking (px). */
const DRAG_MIN_DISTANCE = 4;
/** How long a touch rests before it selects the word under it (ms). */
const LONG_PRESS_DELAY = 500;
/** How far a touch may wander and still be a long press (px). */
const LONG_PRESS_SLOP = 10;
/** The share of the page's width, at each side, where a touch can take hold of the page to turn it. */
const EDGE_ZONE = 0.25;
/** How fast a held page moves when let go to turn over from anywhere (px per ms). */
const FLICK_SPEED = 0.3;
/** How much of the end of a drag tells its speed (ms). */
const FLICK_WINDOW = 100;

/** Where a press has got to. */
type PressPhase =
  /**
   * Down, not selecting yet. A touch waits on its long-press timer, which is
   * null for a mouse and once the touch has moved too far to be a long press.
   */
  | { kind: "pressing"; longPress: number | null }
  /** Selecting, after a mouse drag or a touch held still: the selection as it stands. */
  | { kind: "selecting"; selection: TextSelection | null }
  /** Turning the page by hand (the Curl page-turn style). */
  | { kind: "turning"; page: HeldPage; direction: TurnDirection }
  /** Moving around a zoomed page. */
  | { kind: "panning" }
  /** Zooming with a second finger. */
  | { kind: "pinching"; other: Finger };

interface Finger {
  pointerId: number;
  /** Where it was last. */
  at: Point;
}

interface Sample {
  x: number;
  time: number;
}

/** Whether a page let go at `x` turns over: past the middle of the page, or flicked that way. */
function turnsOver({
  direction,
  recent,
  release,
  middle,
}: {
  direction: TurnDirection;
  recent: readonly Sample[];
  release: Sample;
  middle: number;
}): boolean {
  const onward = direction === "forward" ? -1 : 1;
  if ((release.x - middle) * onward > 0) return true;
  const from = recent.find(({ time }) => release.time - time <= FLICK_WINDOW);
  if (!from || from.time === release.time) return false;
  return ((release.x - from.x) * onward) / (release.time - from.time) >= FLICK_SPEED;
}

/** A press on the page frame, from pointer down to pointer up. */
interface Press extends Finger {
  touch: boolean;
  start: Point;
  /** Where it was in the last FLICK_WINDOW ms, for the speed a held page is let go at. */
  recent: Sample[];
  phase: PressPhase;
}

/**
 * The reader's gestures on the overlay over the Book (ADR-0004). A mouse drag
 * selects text; a touch held still selects the word under it and a drag then
 * extends it; a quick horizontal touch swipe turns the Screen (right to left
 * goes forward). With the Curl page-turn style, a touch dragged in from the
 * page's edge holds the page instead, which follows it until it lets go. In a
 * PDF Book two fingers zoom, and a drag on a zoomed page moves it; only a swipe
 * that starts at the page's edge turns. A tap on a Highlight opens it. While
 * the Highlight popover is open, a tap anywhere
 * closes it instead of turning. Every other tap or click falls through to the
 * turn zones.
 */
export function useReaderGestures({
  view,
  popoverOpen,
  onForward,
  onBack,
  onSelect,
  onOpenHighlight,
  onDismiss,
}: {
  view: { readonly current: ReadingView | null };
  popoverOpen: boolean;
  onForward: () => void;
  onBack: () => void;
  /** A selection was made; it stays drawn until cleared. */
  onSelect: (selection: TextSelection) => void;
  onOpenHighlight: (hit: HighlightHit) => void;
  onDismiss: () => void;
}) {
  const press = useRef<Press | null>(null);
  // Set when a gesture has been handled, so the click that follows it isn't.
  const handled = useRef(false);

  const stopLongPress = () => {
    const phase = press.current?.phase;
    if (phase?.kind !== "pressing" || phase.longPress === null) return;
    window.clearTimeout(phase.longPress);
    phase.longPress = null;
  };
  useEffect(() => () => stopLongPress(), []);

  /** Keep the pointer's moves coming, wherever it goes. */
  const capture = ({ current, target }: { current: Press; target: Element }) => {
    try {
      target.setPointerCapture(current.pointerId);
    } catch {
      // A pointer the browser no longer tracks: its moves still arrive while over the frame.
    }
  };

  /** Turn a press into a selection from where it started to `focus`, and keep the pointer's moves coming. */
  const select = ({
    current,
    focus,
    target,
  }: {
    current: Press;
    focus: Point;
    target: Element;
  }) => {
    if (current.phase.kind === "pressing") capture({ current, target });
    const selection =
      view.current?.select({ anchor: current.start, focus, words: current.touch }) ?? null;
    current.phase = { kind: "selecting", selection };
  };

  /** Take hold of the page, if this touch drags it in from an edge and the Book lets it. */
  const grab = ({ current, at, frame }: { current: Press; at: Point; frame: HTMLElement }) => {
    const dx = at.x - current.start.x;
    const dy = at.y - current.start.y;
    if (Math.abs(dx) <= LONG_PRESS_SLOP || Math.abs(dx) <= Math.abs(dy)) return;
    const direction = dx < 0 ? "forward" : "back";
    const { left, right, width } = frame.getBoundingClientRect();
    const fromEdge = direction === "forward" ? right - current.start.x : current.start.x - left;
    if (fromEdge > width * EDGE_ZONE) return;
    const page = view.current?.grabPage({ direction, at });
    if (!page) return;
    capture({ current, target: frame });
    // The popover hangs over the text it is about, which now moves away.
    if (popoverOpen) onDismiss();
    handled.current = true;
    current.phase = { kind: "turning", page, direction };
  };

  /** Zoom and move the page as one finger of a pinch moves. */
  const pinch = ({ current, other, moved }: { current: Press; other: Finger; moved: Finger }) => {
    const finger = [current, other].find(({ pointerId }) => pointerId === moved.pointerId);
    const zoom = view.current?.zoom;
    if (!finger || !zoom) return;
    const before = spanOf([current.at, other.at]);
    finger.at = moved.at;
    const after = spanOf([current.at, other.at]);
    zoom.by({ factor: after.length / before.length, at: before.middle });
    zoom.pan({ x: after.middle.x - before.middle.x, y: after.middle.y - before.middle.y });
  };

  /** A finger of a pinch left: the one still down moves the page. */
  const endPinch = ({
    current,
    other,
    pointerId,
  }: {
    current: Press;
    other: Finger;
    pointerId: number;
  }) => {
    if (pointerId === current.pointerId) Object.assign(current, other);
    else if (pointerId !== other.pointerId) return;
    current.phase = { kind: "panning" };
  };

  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      // A second finger pinches: the page held by the first springs back.
      if (press.current?.phase.kind === "turning") {
        press.current.phase.page.release(false);
        press.current = null;
      }
      const held = press.current;
      if (
        held?.touch &&
        held.phase.kind !== "pinching" &&
        !event.isPrimary &&
        event.pointerType === "touch" &&
        view.current?.zoom
      ) {
        stopLongPress();
        if (held.phase.kind === "selecting") view.current.clearSelection();
        const at = { x: event.clientX, y: event.clientY };
        held.phase = { kind: "pinching", other: { pointerId: event.pointerId, at } };
        handled.current = true;
        return;
      }
      if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
      stopLongPress();
      const start = { x: event.clientX, y: event.clientY };
      const touch = event.pointerType !== "mouse";
      const current: Press = {
        pointerId: event.pointerId,
        touch,
        start,
        at: start,
        recent: [{ x: start.x, time: event.timeStamp }],
        phase: { kind: "pressing", longPress: null },
      };
      press.current = current;
      handled.current = false;
      if (!touch) return;
      const target = event.currentTarget;
      current.phase = {
        kind: "pressing",
        longPress: window.setTimeout(() => {
          if (press.current === current) select({ current, focus: start, target });
        }, LONG_PRESS_DELAY),
      };
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const current = press.current;
      const at = { x: event.clientX, y: event.clientY };
      if (current?.phase.kind === "pinching") {
        const { other } = current.phase;
        pinch({ current, other, moved: { pointerId: event.pointerId, at } });
        return;
      }
      if (current?.pointerId !== event.pointerId) return;
      const time = event.timeStamp;
      current.recent = [
        ...current.recent.filter((sample) => time - sample.time <= FLICK_WINDOW),
        { x: at.x, time },
      ];
      const last = current.at;
      current.at = at;
      if (current.phase.kind === "panning") {
        view.current?.zoom?.pan({ x: at.x - last.x, y: at.y - last.y });
        return;
      }
      if (current.phase.kind === "pressing") {
        const distance = Math.hypot(at.x - current.start.x, at.y - current.start.y);
        if (current.touch) {
          // A touch that moves before it is held long enough is a swipe or a tap.
          if (distance <= LONG_PRESS_SLOP) return;
          stopLongPress();
          // A zoomed page moves until it is at its edge; from there on this is a swipe.
          const [x, y] = [at.x - current.start.x, at.y - current.start.y];
          const along = Math.abs(x) > Math.abs(y) ? { x, y: 0 } : { x: 0, y };
          if (view.current?.zoom?.pan(along)) {
            current.phase = { kind: "panning" };
            handled.current = true;
            return;
          }
          grab({ current, at, frame: event.currentTarget });
          return;
        }
        if (distance < DRAG_MIN_DISTANCE) return;
      }
      if (current.phase.kind === "turning") {
        current.phase.page.move(at);
        return;
      }
      select({ current, focus: at, target: event.currentTarget });
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const current = press.current;
      if (current?.phase.kind === "pinching") {
        endPinch({ current, other: current.phase.other, pointerId: event.pointerId });
        return;
      }
      if (current?.pointerId !== event.pointerId) return;
      stopLongPress();
      press.current = null;
      if (current.phase.kind === "panning") return;
      if (current.phase.kind === "selecting") {
        handled.current = true;
        if (current.phase.selection) onSelect(current.phase.selection);
        else onDismiss();
        return;
      }
      if (current.phase.kind === "turning") {
        const { page, direction } = current.phase;
        const { left, width } = event.currentTarget.getBoundingClientRect();
        const release = { x: event.clientX, time: event.timeStamp };
        page.release(
          turnsOver({ direction, recent: current.recent, release, middle: left + width / 2 }),
        );
        return;
      }
      if (!current.touch) return;
      const dx = event.clientX - current.start.x;
      const dy = event.clientY - current.start.y;
      if (Math.abs(dx) < SWIPE_MIN_DISTANCE || Math.abs(dx) <= Math.abs(dy)) return;
      handled.current = true;
      if (dx < 0) onForward();
      else onBack();
    },
    onPointerCancel: (event: PointerEvent<HTMLElement>) => {
      const current = press.current;
      if (current?.phase.kind === "pinching") {
        endPinch({ current, other: current.phase.other, pointerId: event.pointerId });
        return;
      }
      if (current?.pointerId !== event.pointerId) return;
      stopLongPress();
      if (current.phase.kind === "selecting") view.current?.clearSelection();
      if (current.phase.kind === "turning") current.phase.page.release(false);
      press.current = null;
    },
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      // A touch held to select would otherwise open the browser's menu.
      if (press.current?.touch) event.preventDefault();
    },
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      // A click from the keyboard (Enter or Space on a turn zone) is the zone's.
      if (event.detail === 0) return;
      const swallow = () => {
        event.preventDefault();
        event.stopPropagation();
      };
      if (handled.current) {
        handled.current = false;
        swallow();
        return;
      }
      if (popoverOpen) {
        swallow();
        onDismiss();
        return;
      }
      const hit = view.current?.highlightAt({ x: event.clientX, y: event.clientY });
      if (!hit) return;
      swallow();
      onOpenHighlight(hit);
    },
  };
}

/** How far apart two fingers are, and the point between them. */
function spanOf([a, b]: [Point, Point]): { length: number; middle: Point } {
  return {
    // Never 0, which nothing can be a multiple of.
    length: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
    middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
  };
}
