import type { PdfZoom } from "@margin/pdf";
import { useEffect, type RefObject } from "react";
import type { ReadingView } from "../show-reading";

/** What a press of + or - multiplies or divides the zoom by. */
const KEY_ZOOM = 1.25;
/** How far an arrow key moves a zoomed page (px). */
const KEY_PAN = 120;
/** Pixels a wheel turns for each line it reports. */
const WHEEL_LINE = 16;
/** Most a single wheel event zooms by (px): a mouse wheel's notch turns much further than a trackpad pinch. */
const WHEEL_ZOOM_MAX = 25;
/** How many px of wheel zoom by a factor of e. */
const WHEEL_ZOOM_SCALE = 100;

export const KEYBOARD_ZOOM = {
  "aria-describedby": "reader-keyboard-zoom",
  "aria-keyshortcuts": "Plus - 0",
};

/** Zoom, or move around a zoomed page, from the keyboard; false when the key did neither. */
export function zoomByKey({
  zoom,
  event,
}: {
  zoom: PdfZoom | null;
  event: KeyboardEvent;
}): boolean {
  if (!zoom) return false;
  switch (event.key) {
    case "+":
    case "=":
      zoom.by({ factor: KEY_ZOOM, at: null });
      return true;
    case "-":
      zoom.by({ factor: 1 / KEY_ZOOM, at: null });
      return true;
    case "0":
      zoom.reset();
      return true;
    case "ArrowRight":
    case "ArrowLeft":
      // A key held down stops at the edge: turning takes another press, as with a swipe.
      return (
        zoom.zoomed &&
        (zoom.pan({ x: event.key === "ArrowRight" ? -KEY_PAN : KEY_PAN, y: 0 }) || event.repeat)
      );
    case "ArrowDown":
      return zoom.pan({ x: 0, y: -KEY_PAN });
    case "ArrowUp":
      return zoom.pan({ x: 0, y: KEY_PAN });
    default:
      return false;
  }
}

/**
 * Zoom a PDF Book with a trackpad pinch, or a wheel with Ctrl held, and move
 * around its zoomed page with two fingers or the wheel. Never turns the page,
 * as neither does in an EPUB Book.
 */
export function useTrackpadZoom({
  overlay,
  view,
}: {
  overlay: RefObject<HTMLElement | null>;
  view: { readonly current: ReadingView | null };
}): void {
  useEffect(() => {
    const target = overlay.current;
    if (!target) return;

    const onWheel = (event: WheelEvent) => {
      const zoom = view.current?.zoom;
      if (!zoom) return;
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : WHEEL_LINE;
      // Browsers send a trackpad pinch as a wheel with Ctrl held.
      if (event.ctrlKey) {
        event.preventDefault();
        const turned = Math.min(Math.max(event.deltaY * unit, -WHEEL_ZOOM_MAX), WHEEL_ZOOM_MAX);
        zoom.by({
          factor: Math.exp(-turned / WHEEL_ZOOM_SCALE),
          at: { x: event.clientX, y: event.clientY },
        });
      } else if (zoom.zoomed) {
        // Even at the edge, or a sideways swipe would go back in the browser's history.
        event.preventDefault();
        zoom.pan({ x: -event.deltaX * unit, y: -event.deltaY * unit });
      }
    };

    // Safari on a Mac sends a pinch as gesture events instead, scaled from where it began.
    let pinched = 1;
    const onGesture = (event: Event) => {
      const zoom = view.current?.zoom;
      if (!zoom || !hasScale(event)) return;
      event.preventDefault();
      if (event.type === "gesturechange") {
        zoom.by({ factor: event.scale / pinched, at: { x: event.clientX, y: event.clientY } });
      }
      pinched = event.scale;
    };

    // Not React's onWheel, which can't prevent the browser's own zoom.
    target.addEventListener("wheel", onWheel, { passive: false });
    // On a touch screen Safari sends these for fingers too, which useReaderGestures follows.
    const gestures = navigator.maxTouchPoints > 0 ? [] : ["gesturestart", "gesturechange"];
    for (const type of gestures) target.addEventListener(type, onGesture, { passive: false });
    return () => {
      target.removeEventListener("wheel", onWheel);
      for (const type of gestures) target.removeEventListener(type, onGesture);
    };
  }, [overlay, view]);
}

/** Whether an event is one of Safari's gesture events, which TypeScript's DOM types leave out. */
function hasScale(
  event: Event,
): event is UIEvent & { scale: number; clientX: number; clientY: number } {
  return (
    event instanceof UIEvent &&
    "scale" in event &&
    typeof event.scale === "number" &&
    "clientX" in event &&
    typeof event.clientX === "number" &&
    "clientY" in event &&
    typeof event.clientY === "number"
  );
}
