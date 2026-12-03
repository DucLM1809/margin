import type { ImportFailure, QueuedImport } from "@margin/core";
import { Button, buttonVariants, cn, ProgressBar } from "@margin/ui";
import { useRef, type RefObject } from "react";
import { Link, useLocation } from "react-router";
import type { MessageKey } from "../i18n/en";
import { t, tPlural } from "../i18n/t";
import { useLibrary } from "../library-context";
import { AppShell } from "./app-shell";
import { Cover } from "./cover";
import { LeftOut, parseImportRouteState, useEpubDrop } from "./drop-zone";

const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });

/**
 * DesktopImporting, "Adding books": the import queue as a table, one row per
 * file, under a header with the summary and the way back to the library. The
 * whole screen takes more dropped .epub files.
 */
export function ImportView() {
  const { imports } = useLibrary();
  const { leftOut: initialLeftOut } = parseImportRouteState(useLocation().state);
  const { dragging, leftOut, dropTarget } = useEpubDrop(initialLeftOut);
  const added = imports.filter((item) => item.status === "added").length;
  const toLibrary = useRef<HTMLAnchorElement>(null);

  return (
    <div {...dropTarget}>
      <AppShell>
        <header className="flex flex-wrap items-end gap-4">
          <div className="mr-auto flex min-w-0 flex-col">
            <h1 className="m-0 font-display text-[clamp(44px,7vw,60px)] leading-[0.95] font-extrabold tracking-[-0.03em]">
              {t("import.title")}
            </h1>
            {/* Always in the page, so screen readers hear the summary change. */}
            <p
              role="status"
              className="m-0 mt-2.5 min-h-[1.1em] font-hand text-2xl leading-[1.1] text-orange-ink"
            >
              {imports.length > 0
                ? tPlural(
                    { key: "import.summary", count: imports.length },
                    { added, total: imports.length },
                  )
                : null}
            </p>
          </div>
          <Link
            ref={toLibrary}
            to="/library"
            className={cn(buttonVariants({ size: "hand" }), "no-underline")}
          >
            {t("import.toLibrary")}
          </Link>
        </header>

        <LeftOut names={leftOut} className="max-w-none" />

        {imports.length > 0 ? (
          <>
            <ImportQueue imports={imports} fallbackFocus={toLibrary} />
            <p className="m-0 text-base leading-normal text-ink-2">{t("import.leaveNote")}</p>
          </>
        ) : (
          <p className="m-0 font-hand text-2xl leading-[1.3] text-ink-2">{t("import.empty")}</p>
        )}
      </AppShell>
      {/* Shows the whole screen takes the files being dragged over it. */}
      {dragging ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-2 rounded-2xl border-2 border-dashed border-orange bg-orange-tint/40"
        />
      ) : null}
    </div>
  );
}

/**
 * One row's grid: the cover slot, then the Book, its status and its action.
 * On a narrow table the status and action go under the Book, and the last of
 * those rows takes what the cover's height leaves over.
 */
const ROW =
  "grid grid-cols-[56px_minmax(0,1fr)] grid-rows-[auto_auto_1fr] items-start gap-x-5 gap-y-1.5 @min-[640px]:grid-cols-[56px_minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,140px)] @min-[640px]:grid-rows-none @min-[640px]:items-center";
/** Under the Book on a narrow table, in its own column on a wide one. */
const NARROW_UNDER_BOOK = "col-start-2 @min-[640px]:col-start-auto";

/** The import queue as a table of its files; Remove keeps focus on a row's action. */
function ImportQueue({
  imports,
  fallbackFocus,
}: {
  imports: readonly QueuedImport[];
  /** Takes focus when Remove leaves no other row with an action. */
  fallbackFocus: RefObject<HTMLAnchorElement | null>;
}) {
  const { dismissImport } = useLibrary();
  const table = useRef<HTMLDivElement>(null);

  // The removed row's button goes, so hand focus to the next row's action,
  // else the one before it, else the way back to the library.
  function remove(importId: QueuedImport["id"]) {
    const actions = [...(table.current?.querySelectorAll<HTMLElement>("[data-row-action]") ?? [])];
    const index = actions.findIndex((action) => action.dataset.rowAction === importId);
    const next = actions[index + 1] ?? actions[index - 1] ?? fallbackFocus.current;
    next?.focus();
    dismissImport(importId);
  }

  return (
    <div className="@container">
      <div
        ref={table}
        role="table"
        aria-label={t("import.queue")}
        className="flex flex-col border-t-[3px] border-ink"
      >
        {/* The column headers name the cells for screen readers; on a narrow table only for them. */}
        <div
          role="row"
          className={cn(
            ROW,
            "border-b border-line py-3 text-sm font-semibold text-ink-2 @max-[640px]:sr-only",
          )}
        >
          <span role="columnheader" className="sr-only">
            {t("import.column.cover")}
          </span>
          <span role="columnheader" className="col-start-2">
            {t("import.column.book")}
          </span>
          <span role="columnheader">{t("import.column.status")}</span>
          <span role="columnheader">{t("import.column.action")}</span>
        </div>
        {imports.map((item) => (
          <QueueRow key={item.id} item={item} onRemove={remove} />
        ))}
      </div>
    </div>
  );
}

function QueueRow({
  item,
  onRemove,
}: {
  item: QueuedImport;
  onRemove: (importId: QueuedImport["id"]) => void;
}) {
  const bookCellId = `import-${item.id}`;
  return (
    <div role="row" className={cn(ROW, "border-b border-line py-4")}>
      <div role="cell" className="row-span-3 @min-[640px]:row-span-1">
        <CoverSlot item={item} />
      </div>
      <div role="cell" id={bookCellId} className="flex min-w-0 flex-col gap-[3px]">
        <span className="font-display text-[19px] leading-tight font-extrabold tracking-[-0.01em] [overflow-wrap:anywhere]">
          {item.status === "added" ? item.book.title : item.file}
        </span>
        {item.status === "added" && item.book.author ? (
          <span className="text-[15px] text-ink-2">{item.book.author}</span>
        ) : null}
      </div>
      <div role="cell" className={cn(NARROW_UNDER_BOOK, "flex min-w-0 flex-col gap-1.5")}>
        <QueueState item={item} />
      </div>
      <div role="cell" className={NARROW_UNDER_BOOK}>
        <QueueAction item={item} describedBy={bookCellId} onRemove={onRemove} />
      </div>
    </div>
  );
}

/** The Book's cover once added; a dashed slot with a warning mark for a file that failed. */
function CoverSlot({ item }: { item: QueuedImport }) {
  switch (item.status) {
    case "waiting":
    case "reading":
      return (
        <div
          aria-hidden="true"
          className={cn(
            "aspect-[2/3] w-full rounded-cover bg-paper-2",
            item.status === "waiting" && "opacity-60",
          )}
        />
      );
    case "added":
      return <Cover book={item.book} />;
    case "failed":
      return (
        <div
          aria-hidden="true"
          className="flex aspect-[2/3] w-full items-center justify-center rounded-cover border-2 border-dashed border-line-drop text-danger"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 4 2.5 20h19z" />
            <path d="M12 10v4.5M12 17.5v.01" />
          </svg>
        </div>
      );
    default: {
      const _exhaustive: never = item;
      return _exhaustive;
    }
  }
}

function QueueState({ item }: { item: QueuedImport }) {
  const statusText = "text-[15px] font-semibold";
  switch (item.status) {
    case "waiting":
      return <span className={cn(statusText, "text-ink-2")}>{t("import.waiting")}</span>;
    case "reading":
      return (
        <>
          <span className={cn(statusText, "text-ink-2 tabular-nums")}>
            {t("import.reading", { percent: percent.format(item.fraction) })}
          </span>
          <ProgressBar
            value={item.fraction}
            label={t("import.readingProgress", { file: item.file })}
            className="h-[5px]"
          />
        </>
      );
    case "added":
      return <span className={cn(statusText, "text-orange-ink")}>{t("import.added")}</span>;
    case "failed":
      return (
        <span className={cn(statusText, "text-danger")}>{t(failureMessage(item.reason))}</span>
      );
    default: {
      const _exhaustive: never = item;
      return _exhaustive;
    }
  }
}

/** Open for an added Book, Remove for a failed file; nothing while a file waits or is read. */
function QueueAction({
  item,
  describedBy,
  onRemove,
}: {
  item: QueuedImport;
  /** Id of the row's Book cell, which says what the action acts on. */
  describedBy: string;
  onRemove: (importId: QueuedImport["id"]) => void;
}) {
  switch (item.status) {
    case "waiting":
    case "reading":
      return null;
    case "added":
      return (
        <Link
          to={`/read/${item.book.id}`}
          data-row-action={item.id}
          aria-describedby={describedBy}
          className="inline-flex min-h-11 items-center rounded-sm text-[15px] font-bold text-ink no-underline hover:underline"
        >
          {t("import.open")}
        </Link>
      );
    case "failed":
      return (
        <Button
          variant="danger"
          data-row-action={item.id}
          aria-describedby={describedBy}
          className="h-11 px-4 text-[15px]"
          onClick={() => onRemove(item.id)}
        >
          {t("import.remove")}
        </Button>
      );
    default: {
      const _exhaustive: never = item;
      return _exhaustive;
    }
  }
}

function failureMessage(reason: ImportFailure): MessageKey {
  switch (reason) {
    case "drm":
      return "import.failed.drm";
    case "damaged":
      return "import.failed.damaged";
    case "fixed-layout":
      return "import.failed.fixed-layout";
    case "not-epub":
      return "import.failed.not-epub";
    case "duplicate":
      return "import.failed.duplicate";
    case "unexpected":
      return "import.failed.unexpected";
    default: {
      const _exhaustive: never = reason;
      return _exhaustive;
    }
  }
}
