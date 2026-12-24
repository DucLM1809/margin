import type { Highlight, HighlightId } from "@margin/core";
import { MARGIN_COLUMN_WIDTH, type Point } from "@margin/epub";
import { BottomSheet, Button, cn } from "@margin/ui";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { t } from "../i18n/t";
import { HIGHLIGHT_LOOK } from "../reading-style";
import { Sheet } from "./sheet";

/**
 * What the reader has open on a Note: the note field, with what has been
 * written in it so far (kept here, so it survives the field moving between a
 * margin column and the sheet), or a Note shown in the sheet.
 */
export type OpenNote =
  | { mode: "writing"; highlightId: HighlightId; draft: string }
  | { mode: "reading"; highlightId: HighlightId };

/** Which Screen of a Spread a margin column is beside. */
export type MarginSide = "left" | "right";

/** A bar in a Highlight's colour, beside its Note or its passage. */
function ColourBar({ highlight }: { highlight: Highlight }) {
  return (
    <span
      aria-hidden="true"
      className={cn("w-1 shrink-0 rounded-full", HIGHLIGHT_LOOK[highlight.colour].swatch)}
    />
  );
}

/** What can be done from a Note or its field. */
export interface NoteActions {
  onDraft: (draft: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/** The start of a Highlight's text, for naming its Note. */
function passageOf(highlight: Highlight): string {
  const text = highlight.text.replace(/\s+/g, " ").trim();
  return text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text;
}

type NoteFieldForm = "margin" | "sheet" | "phone";

/** The field a Note is written in, with Save (disabled while it is blank) and Cancel. */
function NoteField({
  highlight,
  draft,
  form,
  actions,
}: {
  highlight: Highlight;
  draft: string;
  form: NoteFieldForm;
  actions: NoteActions;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const element = field.current;
    if (!element) return;
    element.focus();
    // Editing a Note goes on from its end.
    element.setSelectionRange(element.value.length, element.value.length);
  }, []);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (draft.trim() !== "") actions.onSave();
  };
  const textarea = (
    <textarea
      ref={field}
      aria-label={t("note.on", { passage: passageOf(highlight) })}
      placeholder={t("note.placeholder")}
      rows={{ margin: 5, sheet: 4, phone: 3 }[form]}
      value={draft}
      className={cn(
        "w-full resize-none",
        form === "phone"
          ? "rounded-sm border-0 bg-transparent p-0 font-hand text-[22px] leading-[1.25] text-orange-ink placeholder:text-ink-2"
          : "rounded-lg border border-line bg-reader-page p-2.5 text-ink placeholder:text-ink-2",
        form === "margin" && "text-sm leading-5",
        form === "sheet" && "text-base leading-6",
      )}
      onChange={(event) => actions.onDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Escape cancels here, before a sheet around the field closes on it.
        event.preventDefault();
        event.stopPropagation();
        actions.onCancel();
      }}
    />
  );
  const deleteNote =
    highlight.note === null ? null : (
      <button
        type="button"
        className="mr-auto h-11 rounded-lg px-2 text-sm font-bold text-danger hover:bg-hover"
        onClick={actions.onDelete}
      >
        {t("note.delete")}
      </button>
    );

  if (form === "phone") {
    return (
      <form className="flex flex-col gap-3.5" onSubmit={onSubmit}>
        <label className="flex flex-col gap-1 rounded-xl border-[1.5px] border-line bg-paper px-3.5 pt-2.5 pb-3">
          <span className="text-sm font-semibold text-ink-2">{t("note.yourNote")}</span>
          {textarea}
        </label>
        {deleteNote}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            className="h-[52px] rounded-lg border-[1.5px] border-line text-base font-bold text-ink hover:bg-hover"
            onClick={actions.onCancel}
          >
            {t("note.cancel")}
          </button>
          <Button
            type="submit"
            disabled={draft.trim() === ""}
            className="h-[52px] font-hand text-2xl font-normal"
            variant="ink"
          >
            {t("note.saveNote")}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={onSubmit}>
      {textarea}
      <div className="flex flex-wrap items-center justify-end gap-1">
        {deleteNote}
        <button
          type="button"
          className="h-11 rounded-lg px-3 text-sm font-bold text-ink hover:bg-hover"
          onClick={actions.onCancel}
        >
          {t("note.cancel")}
        </button>
        <Button
          type="submit"
          disabled={draft.trim() === ""}
          className="h-11 px-4 text-sm"
          variant="ink"
        >
          {t("note.save")}
        </Button>
      </div>
    </form>
  );
}

/** A Note as written, with Edit note. */
function NoteText({
  note,
  compact,
  focusEdit,
  onEdit,
}: {
  note: string;
  compact: boolean;
  /** Focus Edit note once shown: the Note was just saved, or opened from its marker. */
  focusEdit: boolean;
  onEdit: () => void;
}) {
  const edit = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focusEdit) edit.current?.focus();
  }, [focusEdit]);

  return (
    <div className="flex flex-col items-start gap-1">
      <p
        className={cn(
          "m-0 font-hand break-words whitespace-pre-wrap text-ink",
          compact ? "text-[19px] leading-6" : "text-[22px] leading-7",
        )}
      >
        {note}
      </p>
      <button
        ref={edit}
        type="button"
        data-note-edit
        className="-ml-2 h-11 rounded-lg px-2 text-sm font-bold text-ink underline decoration-1 underline-offset-2 hover:bg-hover"
        onClick={onEdit}
      >
        {t("note.edit")}
      </button>
    </div>
  );
}

/**
 * A Note in a margin column, or its field while it is written: marked with
 * its Highlight's colour, named after its passage.
 */
export function MarginNote({
  highlight,
  draft,
  focusEdit,
  actions,
}: {
  highlight: Highlight;
  /** What is in the note field while it is open here, else null. */
  draft: string | null;
  focusEdit: boolean;
  actions: NoteActions;
}) {
  return (
    <article aria-label={t("note.on", { passage: passageOf(highlight) })} className="flex gap-2">
      <ColourBar highlight={highlight} />
      <div className="min-w-0 flex-1">
        {draft !== null ? (
          <NoteField highlight={highlight} draft={draft} form="margin" actions={actions} />
        ) : highlight.note !== null ? (
          <NoteText note={highlight.note} compact focusEdit={focusEdit} onEdit={actions.onEdit} />
        ) : null}
      </div>
    </article>
  );
}

/** Space kept between two Notes in a margin column (px). */
const NOTE_GAP = 12;

/**
 * A margin column beside one Screen of a Spread: each Note level with its
 * passage, `top` px below the page frame's top edge, moved down only as far as
 * it takes not to cover the Note above it. Scrolls when they run past its foot.
 */
export function MarginColumn({
  side,
  notes,
}: {
  side: MarginSide;
  notes: readonly { id: string; top: number; content: ReactNode }[];
}) {
  const items = useRef(new Map<string, HTMLElement>());
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(new Map());

  // Each Note's height is known once it is drawn; the ones below move down to clear it.
  useLayoutEffect(() => {
    const measured = new Map(
      [...items.current].map(([id, element]) => [id, element.offsetHeight] as const),
    );
    const same =
      measured.size === heights.size &&
      [...measured].every(([id, height]) => heights.get(id) === height);
    if (!same) setHeights(measured);
  }, [notes, heights]);

  const placed: { id: string; top: number; content: ReactNode }[] = [];
  let next = 0;
  for (const note of [...notes].sort((a, b) => a.top - b.top)) {
    const top = Math.max(note.top, next);
    placed.push({ ...note, top });
    next = top + (heights.get(note.id) ?? 0) + NOTE_GAP;
  }

  return (
    <section
      aria-label={t(side === "left" ? "note.leftMargin" : "note.rightMargin")}
      style={{ width: MARGIN_COLUMN_WIDTH }}
      className="relative shrink-0 overflow-x-hidden overflow-y-auto"
    >
      <div className="relative" style={{ height: next }}>
        {placed.map(({ id, top, content }) => (
          <div
            key={id}
            ref={(element) => {
              if (element) items.current.set(id, element);
              else items.current.delete(id);
            }}
            className="absolute inset-x-0"
            style={{ top }}
          >
            {content}
          </div>
        ))}
      </div>
    </section>
  );
}

/** Size of a Note marker's tap target (px); the mark drawn in it is smaller. */
const MARKER_SIZE = 24;

/**
 * A Note's marker in the text, raised at the end of its passage: `at` is the
 * top right corner of the passage's last line, in px from the page frame's
 * top left corner. It opens the Note.
 */
export function NoteMarker({
  highlight,
  at,
  focus,
  onOpen,
}: {
  highlight: Highlight;
  at: Point;
  /** Take the focus: its Note was just saved from the phone's note sheet, which closed. */
  focus: boolean;
  onOpen: () => void;
}) {
  const marker = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focus) marker.current?.focus();
  }, [focus]);
  return (
    <button
      ref={marker}
      type="button"
      aria-label={t("note.on", { passage: passageOf(highlight) })}
      style={{
        left: at.x,
        // Centred on the line's top edge, like a footnote's mark, to cover as little text as it can.
        top: at.y - MARKER_SIZE / 2 + 4,
        width: MARKER_SIZE,
        height: MARKER_SIZE,
      }}
      // Its text is moving with the page while a page curls over.
      className="absolute z-[6] flex items-center justify-center rounded-full peer-has-[[data-page-curl]]:opacity-0"
      onClick={onOpen}
    >
      <span
        aria-hidden="true"
        className="flex size-[15px] items-center justify-center rounded-full bg-reader-accent text-reader-on-accent"
      >
        <svg
          width="9"
          height="9"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        >
          <path d="M5 7h14M5 12h14M5 17h9" />
        </svg>
      </span>
    </button>
  );
}

/**
 * The Note sheet, below the margin columns' width: the passage, then its Note
 * with Edit note, or the note field.
 */
export function NoteSheet({
  highlight,
  open,
  actions,
  onClose,
}: {
  highlight: Highlight;
  open: OpenNote;
  actions: NoteActions;
  onClose: () => void;
}) {
  return (
    <Sheet
      id="note"
      placement="bottom"
      title={t("note.title")}
      closeLabel={t("note.close")}
      initialFocus="textarea, [data-note-edit]"
      onClose={onClose}
    >
      <div className="mb-4 flex gap-3">
        <ColourBar highlight={highlight} />
        <blockquote className="m-0 line-clamp-4 text-sm leading-5 text-ink-2">
          {highlight.text}
        </blockquote>
      </div>
      {open.mode === "writing" ? (
        <NoteField highlight={highlight} draft={open.draft} form="sheet" actions={actions} />
      ) : highlight.note !== null ? (
        <NoteText note={highlight.note} compact={false} focusEdit onEdit={actions.onEdit} />
      ) : null}
    </Sheet>
  );
}

export function PhoneNoteSheet({
  highlight,
  open,
  actions,
  onClose,
}: {
  highlight: Highlight;
  open: OpenNote;
  actions: NoteActions;
  onClose: () => void;
}) {
  return (
    <BottomSheet
      id="note"
      title={t("note.phoneTitle")}
      closeLabel={t("note.close")}
      onClose={onClose}
    >
      <div className="flex flex-col gap-3.5 px-1">
        <blockquote className="m-0 line-clamp-4 font-display text-base leading-normal font-normal text-ink-2">
          <span
            style={{ background: HIGHLIGHT_LOOK[highlight.colour].fill }}
            className="rounded-[2px] px-0.5 py-px text-ink"
          >
            {highlight.text}
          </span>
        </blockquote>
        {open.mode === "writing" ? (
          <NoteField highlight={highlight} draft={open.draft} form="phone" actions={actions} />
        ) : highlight.note !== null ? (
          <NoteText note={highlight.note} compact={false} focusEdit onEdit={actions.onEdit} />
        ) : null}
      </div>
    </BottomSheet>
  );
}
