import { HIGHLIGHT_COLOURS, type Highlight, type HighlightColour } from "@margin/core";
import type { Box, TextSelection } from "@margin/epub";
import { cn } from "@margin/ui";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { t } from "../i18n/t";
import { HIGHLIGHT_LOOK } from "../reading-style";

/**
 * What the Highlight popover is open on: text just selected, not yet
 * highlighted, or a Highlight that was tapped (or just made), with where it is.
 */
export type PopoverTarget =
  | { kind: "selection"; selection: TextSelection }
  | { kind: "highlight"; highlight: Highlight; box: Box };

/** Where a popover's text is in the app's viewport, the text itself, and its colour if highlighted. */
export function aboutTarget(target: PopoverTarget): {
  box: Box;
  text: string;
  colour: HighlightColour | null;
} {
  switch (target.kind) {
    case "selection":
      return { box: target.selection.box, text: target.selection.text, colour: null };
    case "highlight":
      return { box: target.box, text: target.highlight.text, colour: target.highlight.colour };
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
}

/** Space kept between the popover and the text it is about, and the page frame's edges (px). */
const GAP = 10;

/** ReaderSelect's popover spans the page frame, this far in from each side (px). */
const PHONE_INSET = 18;

const ACTION =
  "h-11 shrink-0 rounded-lg px-3 text-[15px] font-bold disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

/**
 * DesktopReaderSelect's popover over selected text or a tapped Highlight: the
 * Yellow, Green and Pink swatches, then Note (Edit note on a Highlight with
 * one), Copy and, for a Highlight, Delete. It sits above the text, or below
 * when there is no room above, kept inside the page frame. On phones it is
 * ReaderSelect's: an ink bar across the page frame.
 */
export function HighlightPopover({
  frame,
  target,
  phone,
  takeFocus,
  onPick,
  onNote,
  onCopy,
  onDelete,
}: {
  /** The page frame the popover is placed in. */
  frame: RefObject<HTMLElement | null>;
  target: PopoverTarget;
  /** The phone layout: ReaderSelect's ink bar instead of DesktopReaderSelect's card. */
  phone: boolean;
  /** Focus the first swatch: the text was selected with the keyboard. */
  takeFocus: boolean;
  onPick: (colour: HighlightColour) => void;
  /** Open the note field: on the Highlight, or on a Yellow one made from the selection. */
  onNote: () => void;
  onCopy: () => void;
  /** Delete the Highlight; offered only when the target is one. */
  onDelete: () => void;
}) {
  const popover = useRef<HTMLDivElement>(null);
  const firstSwatch = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<{ left: number; right?: number; top: number } | null>(null);
  const { box, colour } = aboutTarget(target);
  const hasNote = target.kind === "highlight" && target.highlight.note !== null;
  // On phones the actions share what the swatches leave.
  const action = cn(
    ACTION,
    phone ? "min-w-0 flex-1 px-1 text-on-ink hover:bg-ink-hover" : "text-ink hover:bg-hover",
  );

  const placed = place !== null;
  useEffect(() => {
    // Once placed: until then it is invisible, and can't take focus.
    if (takeFocus && placed) firstSwatch.current?.focus();
  }, [takeFocus, placed]);

  useLayoutEffect(() => {
    const frameRect = frame.current?.getBoundingClientRect();
    const popoverRect = popover.current?.getBoundingClientRect();
    if (!frameRect || !popoverRect) return;
    const above = box.top - frameRect.top - GAP - popoverRect.height;
    const below = box.bottom - frameRect.top + GAP;
    const top =
      above >= GAP
        ? above
        : Math.min(below, Math.max(GAP, frameRect.height - popoverRect.height - GAP));
    if (phone) {
      setPlace({ left: PHONE_INSET, right: PHONE_INSET, top });
      return;
    }
    const centre = (box.left + box.right) / 2 - frameRect.left;
    const left = Math.min(
      Math.max(centre - popoverRect.width / 2, GAP),
      Math.max(GAP, frameRect.width - popoverRect.width - GAP),
    );
    setPlace({ left, top });
  }, [frame, box, phone]);

  return (
    <div
      ref={popover}
      role="toolbar"
      aria-label={t(target.kind === "selection" ? "highlight.selection" : "highlight.highlight")}
      style={place ?? undefined}
      className={cn(
        "absolute z-10 flex items-center gap-0.5 rounded-[14px] p-1.5 shadow-reader-popover",
        phone
          ? "bg-ink text-on-ink"
          : "max-w-[calc(100%-20px)] flex-wrap justify-center border border-line bg-card text-ink",
        // Measured unseen first, then shown where it fits.
        !place && "invisible",
      )}
    >
      {HIGHLIGHT_COLOURS.map((option, index) => (
        <button
          key={option}
          ref={index === 0 ? firstSwatch : undefined}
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
              HIGHLIGHT_LOOK[option].swatch,
              option === colour &&
                (phone
                  ? "shadow-[0_0_0_3px_var(--ink),0_0_0_5px_var(--on-ink)]"
                  : "shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--ink)]"),
            )}
          />
        </button>
      ))}
      <span
        aria-hidden="true"
        className={cn("mx-1.5 h-[26px] w-px shrink-0", phone ? "bg-ink-2" : "bg-line")}
      />
      <button type="button" className={action} onClick={onNote}>
        {t(hasNote ? "highlight.editNote" : "highlight.note")}
      </button>
      <button type="button" className={action} onClick={onCopy}>
        {t("highlight.copy")}
      </button>
      {target.kind === "highlight" ? (
        <button type="button" className={action} onClick={onDelete}>
          {t("highlight.delete")}
        </button>
      ) : null}
    </div>
  );
}
