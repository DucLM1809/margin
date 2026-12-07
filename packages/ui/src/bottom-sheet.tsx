import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { cn } from "./cn";

/** How far the sheet must be pulled down, in px, for letting go to close it. */
const SWIPE_CLOSE_DISTANCE = 80;

/** What Tab can reach inside the sheet (a hidden file input, say, it can't). */
const TABBABLE = [
  "a[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
]
  .map((selector) => `${selector}:not([hidden])`)
  .join(", ");

export interface BottomSheetProps {
  /** The sheet's heading, which names it. */
  title: string;
  /** The Close button's name. */
  closeLabel: string;
  /** Asks for the sheet to close: Close, the scrim, a swipe down or Escape. */
  onClose: () => void;
  /** The dialog's id, for its opener's aria-controls. */
  id?: string;
  /**
   * The dialog's name, when it isn't the heading (Contents, headed by its
   * Book's title). The heading names it otherwise.
   */
  label?: string;
  /** A picture before the heading (a Book's cover); the heading is then smaller. */
  lead?: ReactNode;
  /** A line under the heading (a Book's author). */
  detail?: string;
  /** Classes for the sheet itself, such as a fixed height. */
  className?: string;
  children: ReactNode;
}

/**
 * The phone artboards' bottom sheet: a modal dialog rising from the bottom
 * edge over a scrim, with a drag handle and Close. Tapping the scrim, pulling
 * it down by its handle or heading, Close and Escape all ask to close it.
 * Shown while mounted: it takes focus (its first control, else Close), keeps
 * Tab inside it, stops the page behind it scrolling, and on unmounting hands
 * focus back to what had it. It rises without animation under reduced motion.
 */
export function BottomSheet({
  title,
  closeLabel,
  onClose,
  id,
  label,
  lead,
  detail,
  className,
  children,
}: BottomSheetProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ pointerId: number; startY: number; distance: number } | null>(null);
  const requestClose = useRef(onClose);
  useEffect(() => {
    requestClose.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    // Escape is the dialog's cancel; the browser may also close it on its own
    // (without a cancel it can refuse), so either way ask for the sheet to go.
    const onCancel = (event: Event) => {
      event.preventDefault();
      requestClose.current();
    };
    const onNativeClose = () => requestClose.current();
    const opener = document.activeElement;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    element.showModal();
    element.addEventListener("cancel", onCancel);
    element.addEventListener("close", onNativeClose);
    const first = body.current?.querySelector<HTMLElement>(TABBABLE) ?? close.current;
    first?.focus();
    return () => {
      // Closing it here, as it goes, is not the reader asking to close it.
      element.removeEventListener("cancel", onCancel);
      element.removeEventListener("close", onNativeClose);
      root.style.overflow = overflow;
      if (element.open) element.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  // A click on the dialog outside its box landed on the scrim (its ::backdrop).
  function onClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return;
    const box = event.currentTarget.getBoundingClientRect();
    const inside =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;
    if (!inside) onClose();
  }

  // Keep Tab going round the sheet's own controls.
  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const tabbable = [...event.currentTarget.querySelectorAll<HTMLElement>(TABBABLE)];
    const first = tabbable[0];
    const last = tabbable.at(-1);
    if (!first || !last) return;
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === event.currentTarget)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    // Close and the like keep their own presses.
    if (event.target instanceof Element && event.target.closest("button, a, input")) return;
    drag.current = { pointerId: event.pointerId, startY: event.clientY, distance: 0 };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A pointer the browser doesn't know as active; its moves still reach the handle.
    }
    dialog.current?.setAttribute("data-dragging", "");
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    current.distance = Math.max(0, event.clientY - current.startY);
    dialog.current?.style.setProperty("translate", `0 ${current.distance}px`);
  }

  function onPointerEnd(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    drag.current = null;
    dialog.current?.removeAttribute("data-dragging");
    // Pulled far enough asks to close it; short of that, or if it stays, it settles back.
    const distance = Math.max(current.distance, event.clientY - current.startY);
    const element = dialog.current;
    if (event.type === "pointerup" && distance >= SWIPE_CLOSE_DISTANCE) {
      onClose();
      requestAnimationFrame(() => element?.style.removeProperty("translate"));
    } else {
      element?.style.removeProperty("translate");
    }
  }

  return (
    // A click on the dialog itself is a scrim tap; Escape is its keyboard twin.
    <dialog
      ref={dialog}
      id={id}
      aria-labelledby={label === undefined ? titleId : undefined}
      aria-label={label}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={cn(
        "inset-x-0 top-auto bottom-0 m-0 mx-auto flex max-h-[92dvh] w-full max-w-[560px] flex-col overflow-y-auto overscroll-contain rounded-t-sheet border-0 bg-card p-0 text-ink shadow-sheet",
        "backdrop:bg-scrim motion-safe:animate-sheet-up motion-safe:backdrop:animate-scrim-in",
        "motion-safe:transition-[translate] motion-safe:duration-(--motion-sheet) data-dragging:transition-none",
        className,
      )}
    >
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        className="sticky top-0 z-[1] flex touch-none flex-col bg-card px-4 pt-2"
      >
        <div aria-hidden="true" className="mb-2 h-1 w-9 self-center rounded-full bg-line" />
        <div className="flex items-center justify-between gap-3.5 px-1 pb-2">
          {lead}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2
              id={titleId}
              className={cn(
                "m-0 font-display leading-tight font-extrabold",
                lead ? "text-xl tracking-[-0.01em]" : "text-[28px] tracking-[-0.015em]",
              )}
            >
              {title}
            </h2>
            {detail ? <p className="m-0 text-sm text-ink-2">{detail}</p> : null}
          </div>
          <button
            ref={close}
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-paper text-ink hover:bg-hover"
          >
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      </div>
      <div ref={body} className="px-4 pb-[max(24px,calc(env(safe-area-inset-bottom)+12px))]">
        {children}
      </div>
    </dialog>
  );
}
