import type { ImportFailure, QueuedImport } from "@margin/core";
import { Button, buttonVariants, cn, ProgressBar } from "@margin/ui";
import { useRef, type RefObject } from "react";
import { Link, useLocation } from "react-router";
import type { MessageKey } from "../i18n/en";
import { t, tPlural } from "../i18n/t";
import { useLibrary } from "../library-context";
import { AppShell, TITLE_HEADING, useDesktopLayout, type Layout } from "./app-shell";
import { Cover } from "./cover";
import { LeftOut, parseImportRouteState, useBookDrop } from "./drop-zone";
import { ReloadMargin } from "./reload-margin";

const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });

/**
 * DesktopImporting, "Adding books": the import queue as a table, one row per
 * file, under a header with the summary and the way back to the library. The
 * whole screen takes more dropped files. On a phone (Importing) the
 * header has a back link above it, Go to library stays at the bottom of the
 * window in place of the tab bar, and the rows stack.
 */
export function ImportView() {
  const desktop = useDesktopLayout();
  const { imports } = useLibrary();
  const { leftOut: initialLeftOut } = parseImportRouteState(useLocation().state);
  const { dragging, leftOut, dropTarget } = useBookDrop(initialLeftOut);
  const added = imports.filter((item) => item.status === "added").length;
  // A reload would lose the files still under way.
  const offersReload =
    imports.some((item) => item.status === "failed" && item.reason === "engine-not-loaded") &&
    !imports.some((item) => item.status === "waiting" || item.status === "reading");
  const toLibrary = useRef<HTMLAnchorElement>(null);

  // Always in the page, so screen readers hear the summary change.
  const summary = (
    <p
      role="status"
      className={cn(
        "m-0 min-h-[1.1em] font-hand leading-[1.1] text-orange-ink",
        desktop ? "mt-2.5 text-2xl" : "mt-2 text-[22px]",
      )}
    >
      {imports.length > 0
        ? tPlural(
            { key: "import.summary", count: imports.length },
            { added, total: imports.length },
          )
        : null}
    </p>
  );

  return (
    <div {...dropTarget}>
      <AppShell phoneFooter={<PhoneFooter toLibrary={toLibrary} />}>
        {desktop ? (
          <header className="flex flex-wrap items-end gap-4">
            <div className="mr-auto flex min-w-0 flex-col">
              <h1 className={TITLE_HEADING}>{t("import.title")}</h1>
              {summary}
            </div>
            <Link
              ref={toLibrary}
              to="/library"
              className={cn(buttonVariants({ size: "hand" }), "no-underline")}
            >
              {t("import.toLibrary")}
            </Link>
          </header>
        ) : (
          <div className="-mt-6 flex flex-col gap-2">
            <Link
              to="/library"
              aria-label={t("import.back")}
              className="-ml-3 flex size-11 items-center justify-center rounded-full text-ink hover:bg-hover"
            >
              <svg
                aria-hidden="true"
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M15 5l-7 7 7 7" />
              </svg>
            </Link>
            <header className="flex flex-col">
              <h1
                className={cn(TITLE_HEADING, "text-[42px] leading-[1.02] [overflow-wrap:anywhere]")}
              >
                {t("import.title")}
              </h1>
              {summary}
            </header>
          </div>
        )}

        <LeftOut names={leftOut} className="max-w-none" />

        {imports.length > 0 ? (
          <>
            <ImportQueue
              imports={imports}
              fallbackFocus={toLibrary}
              layout={desktop ? "desktop" : "phone"}
            />
            {offersReload ? <ReloadMargin className="self-start" /> : null}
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

/** Importing's Go to library, kept at the bottom of the window on a phone. */
function PhoneFooter({ toLibrary }: { toLibrary: RefObject<HTMLAnchorElement | null> }) {
  return (
    <div className="sticky bottom-0 z-10 border-t border-line bg-paper px-5 pt-3 pb-[max(16px,env(safe-area-inset-bottom))]">
      <Link
        ref={toLibrary}
        to="/library"
        className={cn(buttonVariants({ size: "hand" }), "w-full no-underline")}
      >
        {t("import.toLibrary")}
      </Link>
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

/**
 * How the queue looks in each layout. On a phone (Importing) every row is the
 * narrow one: the cover beside the Book, its status and its action, one under
 * the other, in the phone's type sizes.
 */
const QUEUE: Record<
  Layout,
  {
    table: string;
    headers: string;
    row: string;
    cover: string;
    book: string;
    title: string;
    author: string;
    underBook: string;
    status: string;
    remove: { className: string; label: MessageKey };
  }
> = {
  desktop: {
    table: "border-t-[3px] border-ink",
    headers: "@max-[640px]:sr-only",
    row: cn(ROW, "py-4"),
    cover: "row-span-3 @min-[640px]:row-span-1",
    book: "",
    title: "font-display text-[19px] leading-tight font-extrabold tracking-[-0.01em]",
    author: "text-[15px]",
    underBook: NARROW_UNDER_BOOK,
    status: "text-[15px]",
    remove: { className: "h-11", label: "import.remove" },
  },
  phone: {
    table: "",
    headers: "sr-only",
    row: "grid grid-cols-[52px_minmax(0,1fr)] grid-rows-[auto_auto_1fr] items-start gap-x-3.5 gap-y-[3px] py-3.5",
    cover: "row-span-3",
    book: "pt-0.5",
    title: "text-base font-bold",
    author: "text-sm",
    underBook: "col-start-2",
    status: "text-sm",
    remove: { className: "mt-1.5 h-11", label: "import.removeFromList" },
  },
};

/** The import queue as a table of its files; Remove keeps focus on a row's action. */
function ImportQueue({
  imports,
  fallbackFocus,
  layout,
}: {
  imports: readonly QueuedImport[];
  /** Takes focus when Remove leaves no other row with an action. */
  fallbackFocus: RefObject<HTMLAnchorElement | null>;
  layout: Layout;
}) {
  const look = QUEUE[layout];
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
        className={cn("flex flex-col", look.table)}
      >
        {/* The column headers name the cells for screen readers; on a narrow table only for them. */}
        <div
          role="row"
          className={cn(
            look.row,
            "border-b border-line py-3 text-sm font-semibold text-ink-2",
            look.headers,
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
          <QueueRow key={item.id} item={item} layout={layout} onRemove={remove} />
        ))}
      </div>
    </div>
  );
}

function QueueRow({
  item,
  layout,
  onRemove,
}: {
  item: QueuedImport;
  layout: Layout;
  onRemove: (importId: QueuedImport["id"]) => void;
}) {
  const bookCellId = `import-${item.id}`;
  const look = QUEUE[layout];
  return (
    <div role="row" className={cn(look.row, "border-b border-line")}>
      <div role="cell" className={look.cover}>
        <CoverSlot item={item} />
      </div>
      <div role="cell" id={bookCellId} className={cn("flex min-w-0 flex-col gap-[3px]", look.book)}>
        <span className={cn("[overflow-wrap:anywhere]", look.title)}>
          {item.status === "added" ? item.book.title : item.file}
        </span>
        {item.status === "added" && item.book.author ? (
          <span className={cn("text-ink-2", look.author)}>{item.book.author}</span>
        ) : null}
      </div>
      <div role="cell" className={cn(look.underBook, "flex min-w-0 flex-col gap-1.5")}>
        <QueueState item={item} layout={layout} />
      </div>
      <div role="cell" className={look.underBook}>
        <QueueAction item={item} layout={layout} describedBy={bookCellId} onRemove={onRemove} />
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

function QueueState({ item, layout }: { item: QueuedImport; layout: Layout }) {
  const statusText = cn("font-semibold", QUEUE[layout].status);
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
  layout,
  describedBy,
  onRemove,
}: {
  item: QueuedImport;
  layout: Layout;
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
          className={cn("px-4 text-[15px]", QUEUE[layout].remove.className)}
          onClick={() => onRemove(item.id)}
        >
          {t(QUEUE[layout].remove.label)}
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
    case "locked":
      return "import.failed.locked";
    case "scanned":
      return "import.failed.scanned";
    case "duplicate":
      return "import.failed.duplicate";
    case "engine-not-loaded":
      return "import.failed.engine-not-loaded";
    case "unexpected":
      return "import.failed.unexpected";
    default: {
      const _exhaustive: never = reason;
      return _exhaustive;
    }
  }
}
