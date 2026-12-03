import { HIGHLIGHT_COLOURS, type HighlightColour } from "@margin/core";
import type { Box } from "@margin/epub";
import { cn } from "@margin/ui";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { t } from "../i18n/t";

/** The swatch colour of each Highlight colour (tokens.css: --sw-*), the same in every theme. */
const SWATCH: Record<HighlightColour, string> = {
  YELLOW: "bg-sw-butter",
  GREEN: "bg-sw-sage",
  PINK: "bg-sw-blush",
};

/** Space kept between the popover and the text it is about, and the page frame's edges (px). */
const GAP = 10;

const ACTION =
  "h-11 shrink-0 rounded-lg px-3 text-[15px] font-bold text-ink hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

/**
 * DesktopReaderSelect's popover over selected text or a tapped Highlight: the
 * Yellow, Green and Pink swatches, then Note, Copy and, for a Highlight,
 * Delete. It sits above the text, or below when there is no room above, kept
 * inside the page frame.
 */
export function HighlightPopover({
  frame,
  box,
  colour,
  onPick,
  onCopy,
  onDelete,
}: {
  /** The page frame the popover is placed in. */
  frame: RefObject<HTMLElement | null>;
  /** Where the text is, in the app's viewport. */
  box: Box;
  /** The Highlight's colour; null for a selection not yet highlighted. */
  colour: HighlightColour | null;
  onPick: (colour: HighlightColour) => void;
  onCopy: () => void;
  /** Delete the Highlight; absent for a selection. */
  onDelete?: () => void;
}) {
  const popover = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const area = frame.current?.getBoundingClientRect();
    const own = popover.current?.getBoundingClientRect();
    if (!area || !own) return;
    const above = box.top - area.top - GAP - own.height;
    const below = box.bottom - area.top + GAP;
    const top =
      above >= GAP ? above : Math.min(below, Math.max(GAP, area.height - own.height - GAP));
    const centre = (box.left + box.right) / 2 - area.left;
    const left = Math.min(
      Math.max(centre - own.width / 2, GAP),
      Math.max(GAP, area.width - own.width - GAP),
    );
    setPlace({ left, top });
  }, [frame, box]);

  return (
    <div
      ref={popover}
      role="toolbar"
      aria-label={t(colour === null ? "highlight.selection" : "highlight.highlight")}
      style={place ?? undefined}
      className={cn(
        "absolute z-10 flex max-w-[calc(100%-20px)] flex-wrap items-center justify-center gap-0.5 rounded-[14px] border border-line bg-card p-1.5 text-ink shadow-reader-popover",
        // Measured unseen first, then shown where it fits.
        !place && "invisible",
      )}
    >
      {HIGHLIGHT_COLOURS.map((option) => (
        <button
          key={option}
          type="button"
          aria-label={t(`highlight.${option}`)}
          aria-pressed={option === colour}
          className="flex size-11 shrink-0 items-center justify-center rounded-full transition-transform duration-(--motion-press) hover:scale-[1.08] motion-reduce:transition-none motion-reduce:hover:scale-100"
          onClick={() => onPick(option)}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-[26px] rounded-full",
              SWATCH[option],
              option === colour && "shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--ink)]",
            )}
          />
        </button>
      ))}
      <span aria-hidden="true" className="mx-1.5 h-[26px] w-px shrink-0 bg-line" />
      {/* Note in the margin comes with #47. */}
      <button type="button" disabled className={ACTION}>
        {t("highlight.note")}
      </button>
      <button type="button" className={ACTION} onClick={onCopy}>
        {t("highlight.copy")}
      </button>
      {onDelete ? (
        <button type="button" className={ACTION} onClick={onDelete}>
          {t("highlight.delete")}
        </button>
      ) : null}
    </div>
  );
}
