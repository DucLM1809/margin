import type { BookView, Box, Point, TextSelection } from "@margin/epub";
import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

/** Shortest horizontal touch drag that counts as a swipe (px). */
const SWIPE_MIN_DISTANCE = 40;
/** How far a mouse moves with its button held before it is selecting, not clicking (px). */
const DRAG_MIN_DISTANCE = 4;
/** How long a touch rests before it selects the word under it (ms). */
const LONG_PRESS_DELAY = 500;
/** How far a touch may wander and still be a long press (px). */
const LONG_PRESS_SLOP = 10;

/** A press on the page frame, from pointer down to pointer up. */
interface Press {
  pointerId: number;
  touch: boolean;
  start: Point;
  /** Set once the press has become a selection: a mouse drag, or a touch held still. */
  selecting: boolean;
  /** The selection as it stands, while selecting. */
  selection: TextSelection | null;
  /** The long-press timer, for a touch. */
  timer: number | null;
}

/**
 * The reader's gestures on the overlay over the Book (ADR-0004). A mouse drag
 * selects text; a touch held still selects the word under it and a drag then
 * extends it; a quick horizontal touch swipe turns the Screen (right to left
 * goes forward). A tap on a Highlight opens it. While a selection or a
 * Highlight is open, a tap anywhere dismisses it instead of turning. Every
 * other tap or click falls through to the turn zones.
 */
export function useReaderGestures({
  view,
  open,
  onForward,
  onBack,
  onSelect,
  onOpenHighlight,
  onDismiss,
}: {
  view: { readonly current: BookView | null };
  /** Whether a selection or a Highlight is open. */
  open: boolean;
  onForward: () => void;
  onBack: () => void;
  /** A selection was made; it stays drawn until cleared. */
  onSelect: (selection: TextSelection) => void;
  onOpenHighlight: (highlight: { id: string; box: Box }) => void;
  onDismiss: () => void;
}) {
  const press = useRef<Press | null>(null);
  // Set when a gesture has been handled, so the click that follows it isn't.
  const handled = useRef(false);

  const stopTimer = () => {
    if (press.current?.timer != null) window.clearTimeout(press.current.timer);
    if (press.current) press.current.timer = null;
  };
  useEffect(() => () => stopTimer(), []);

  const select = (current: Press, focus: Point) => {
    current.selection =
      view.current?.select({ anchor: current.start, focus, words: current.touch }) ?? null;
  };

  const startSelecting = ({ current, target }: { current: Press; target: Element }) => {
    current.selecting = true;
    try {
      // Keep the pointer's moves coming here, wherever it goes.
      target.setPointerCapture(current.pointerId);
    } catch {
      // A pointer the browser no longer tracks: its moves still arrive while over the frame.
    }
  };

  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
      stopTimer();
      const start = { x: event.clientX, y: event.clientY };
      const touch = event.pointerType !== "mouse";
      const current: Press = {
        pointerId: event.pointerId,
        touch,
        start,
        selecting: false,
        selection: null,
        timer: null,
      };
      press.current = current;
      handled.current = false;
      if (touch) {
        const target = event.currentTarget;
        current.timer = window.setTimeout(() => {
          current.timer = null;
          if (press.current !== current) return;
          startSelecting({ current, target });
          select(current, start);
        }, LONG_PRESS_DELAY);
      }
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const current = press.current;
      if (current?.pointerId !== event.pointerId) return;
      const at = { x: event.clientX, y: event.clientY };
      const distance = Math.hypot(at.x - current.start.x, at.y - current.start.y);
      if (!current.selecting) {
        if (current.touch) {
          // A touch that moves before it is held long enough is a swipe or a tap.
          if (distance > LONG_PRESS_SLOP) stopTimer();
          return;
        }
        if (distance < DRAG_MIN_DISTANCE) return;
        startSelecting({ current, target: event.currentTarget });
      }
      select(current, at);
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const current = press.current;
      if (current?.pointerId !== event.pointerId) return;
      stopTimer();
      press.current = null;
      if (current.selecting) {
        handled.current = true;
        if (current.selection) onSelect(current.selection);
        else onDismiss();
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
      if (press.current?.pointerId !== event.pointerId) return;
      stopTimer();
      if (press.current.selecting) view.current?.clearSelection();
      press.current = null;
    },
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      // A touch held to select would otherwise open the browser's menu.
      if (press.current?.touch) event.preventDefault();
    },
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      const swallow = () => {
        event.preventDefault();
        event.stopPropagation();
      };
      // A click from the keyboard (Enter or Space on a turn zone) is the zone's.
      if (event.detail === 0) return;
      if (handled.current) {
        handled.current = false;
        swallow();
        return;
      }
      if (open) {
        swallow();
        onDismiss();
        return;
      }
      const highlight = view.current?.highlightAt({ x: event.clientX, y: event.clientY });
      if (!highlight) return;
      swallow();
      onOpenHighlight(highlight);
    },
  };
}
