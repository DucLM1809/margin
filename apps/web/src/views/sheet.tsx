import { CONTENTS_PANEL_WIDTH } from "@margin/epub";
import { cn } from "@margin/ui";
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";

/**
 * Where a reader sheet sits: rising from the bottom edge (below the wide
 * layout), as a side panel left of the page frame, or as a popover under its toggle.
 */
export type SheetPlacement = "bottom" | "side" | "popover";

const PLACEMENTS: Record<
  SheetPlacement,
  { frame: string; surface: string; style?: CSSProperties }
> = {
  bottom: {
    frame:
      "fixed inset-x-0 top-auto bottom-0 z-20 mx-auto max-h-[min(78dvh,640px)] w-full max-w-[460px] rounded-t-sheet border border-b-0 shadow-reader-popover motion-safe:animate-[sheet-in_var(--motion-toast)_ease-out]",
    surface: "bg-card",
  },
  // The Contents panel: in the reader's row, so the page frame narrows beside
  // it (WIDE_MIN_WIDTH in @margin/epub counts its width); top bar to footer.
  side: {
    frame: "static h-auto shrink-0 self-stretch border-0 border-r",
    surface: "bg-reader-chrome",
    style: { width: CONTENTS_PANEL_WIDTH },
  },
  // Anchored to the toggle's wrapper. Its height leaves the top bar (64 px),
  // the 8 px drop, the footer (up to 60 px) and 20 px of air: 152 px.
  popover: {
    frame:
      "absolute top-full right-0 left-auto z-20 mt-2 max-h-[calc(100dvh-152px)] w-[330px] max-w-[calc(100vw-16px)] rounded-xl border shadow-reader-popover motion-safe:animate-[popover-in_var(--motion-toast)_ease-out]",
    surface: "bg-card",
  },
};

/**
 * A reader sheet. Non-modal, so the Book stays in view beside or behind it.
 * On opening it focuses the first element matching `initialFocus`; Escape
 * (wherever focus is, since the reader may have moved on to the Book) or Close
 * shuts it and returns focus to what opened it.
 */
export function Sheet({
  id,
  placement,
  title,
  closeLabel,
  initialFocus,
  onClose,
  children,
}: {
  id: string;
  placement: SheetPlacement;
  title: string;
  closeLabel: string;
  /** CSS selector for what to focus on opening; the Close button when nothing matches. */
  initialFocus: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);

  // What opened the sheet, read before anything inside it (a field) takes focus on mounting.
  useLayoutEffect(() => {
    opener.current = document.activeElement;
  }, []);

  useEffect(() => {
    const target = sheet.current?.querySelector<HTMLElement>(initialFocus) ?? close.current;
    target?.focus();
    return () => {
      const element = opener.current;
      if (element instanceof HTMLElement && element.isConnected) element.focus();
    };
    // Focus moves once, when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initialFocus only matters on opening.
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const { frame, surface, style } = PLACEMENTS[placement];
  return (
    <dialog
      ref={sheet}
      id={id}
      open
      aria-labelledby={`${id}-title`}
      style={style}
      className={cn("m-0 flex flex-col overflow-y-auto border-line p-0 text-ink", frame, surface)}
    >
      <div
        className={cn(
          "sticky top-0 z-[1] flex items-center justify-between gap-3 px-5 pt-4 pb-2",
          surface,
        )}
      >
        <h2 id={`${id}-title`} className="m-0 font-display text-lg font-semibold">
          {title}
        </h2>
        <button
          ref={close}
          type="button"
          aria-label={closeLabel}
          className="flex size-11 items-center justify-center rounded-lg text-ink hover:bg-hover"
          onClick={onClose}
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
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
      <div className="px-5 pb-6">{children}</div>
    </dialog>
  );
}
