import {
  browseShelf,
  SHELF_FILTERS,
  shelfCounts,
  type Book,
  type ShelfCounts,
  type ShelfFilter,
} from "@margin/core";
import { Button, buttonVariants, Chip, cn, ProgressBar, SearchField } from "@margin/ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { MessageKey } from "../i18n/en";
import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import { AppShell } from "./app-shell";
import { Cover } from "./cover";
import { DropZone } from "./drop-zone";
import { Sheet } from "./sheet";
import { Shelf } from "./shelf";
import { Underline } from "./underline";

/** How many recent Books the row shows. */
const RECENT_LIMIT = 6;

const plural = new Intl.PluralRules("en");
const count = new Intl.NumberFormat();

export function LibraryView() {
  const { books, recent, refresh } = useLibrary();
  const [last] = recent;
  const counts = useMemo(() => shelfCounts(books), [books]);

  // Reading changes Book status and progress; show what it left behind.
  useEffect(() => {
    void refresh().catch(() => {});
  }, [refresh]);

  return (
    <AppShell>
      {books.length === 0 ? (
        <EmptyLibrary />
      ) : (
        <>
          <LibraryHeader
            subtitle={t(
              plural.select(counts.all) === "one" ? "library.summary.one" : "library.summary.other",
              { books: counts.all, reading: counts.reading },
            )}
            action={<AddBooks />}
          />
          {last ? <ContinueReading book={last} /> : null}
          {recent.length > 0 ? <RecentBooks books={recent.slice(0, RECENT_LIMIT)} /> : null}
          <BrowseShelf books={books} counts={counts} />
        </>
      )}
    </AppShell>
  );
}

const FILTER_LABELS: Record<ShelfFilter, MessageKey> = {
  all: "library.filter.all",
  reading: "library.filter.reading",
  new: "library.filter.new",
  finished: "library.filter.finished",
  favorites: "library.filter.favorites",
};

/** What an empty grid says under each filter when no search explains it. */
const FILTER_EMPTY: Record<ShelfFilter, MessageKey> = {
  all: "library.noMatch",
  reading: "library.noneReading",
  new: "library.noneNew",
  finished: "library.noneFinished",
  favorites: "library.noFavorites",
};

/** The grid, narrowed by one filter chip and a search by title or author. */
function BrowseShelf({ books, counts }: { books: Book[]; counts: ShelfCounts }) {
  const [filter, setFilter] = useState<ShelfFilter>("all");
  const [search, setSearch] = useState("");
  const shown = useMemo(() => browseShelf(books, { filter, search }), [books, filter, search]);
  // No favorites at all says how to add one, even mid-search.
  const noFavorites = filter === "favorites" && counts.favorites === 0;
  const empty: MessageKey =
    search.trim() === "" || noFavorites ? FILTER_EMPTY[filter] : "library.noMatch";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div role="group" aria-label={t("library.filters")} className="flex flex-wrap gap-2">
          {SHELF_FILTERS.map((option) => (
            <Chip key={option} selected={option === filter} onClick={() => setFilter(option)}>
              {t(FILTER_LABELS[option])}{" "}
              <span
                className={cn("tabular-nums", option === filter ? "text-on-ink-2" : "text-ink-2")}
              >
                {count.format(counts[option])}
              </span>
            </Chip>
          ))}
        </div>
        <SearchField
          aria-label={t("library.search")}
          placeholder={t("library.search.placeholder")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="w-full sm:w-[min(100%,300px)]"
        />
      </div>
      {shown.length > 0 ? <Shelf books={shown} /> : null}
      {/* Always in the page, so screen readers hear the message when it appears. */}
      <div role="status">
        {shown.length === 0 ? (
          <p className="m-0 py-10 text-center font-hand text-[21px] leading-[1.3] text-orange-ink">
            {t(empty)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** The last-opened Book, where its reader left it, one click from reading on. */
function ContinueReading({ book }: { book: Book }) {
  const page = book.progress?.page ?? 1;
  const chapter = book.progress?.chapter ?? null;
  return (
    <section
      aria-labelledby="continue-heading"
      className="flex items-center gap-[clamp(16px,3vw,32px)] rounded-xl border border-line bg-card p-[clamp(16px,2.5vw,28px)]"
    >
      <div className="w-[clamp(84px,14vw,120px)] shrink-0">
        <Cover book={book} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h2
          id="continue-heading"
          className="m-0 font-hand text-xl leading-none font-normal text-orange-ink"
        >
          {t("library.continue")}
        </h2>
        <p className="m-0 line-clamp-2 font-display text-[clamp(20px,2.6vw,28px)] leading-tight font-extrabold tracking-[-0.02em]">
          {book.title}
        </p>
        <p className="m-0 text-sm text-ink-2 tabular-nums">
          {chapter === null
            ? t("library.continue.page", { page, pageCount: book.pageCount })
            : t("library.continue.chapterPage", { chapter, page, pageCount: book.pageCount })}
        </p>
        <ProgressBar
          value={book.progress?.fraction ?? 0}
          label={t("book.progress", { title: book.title })}
          className="max-w-[360px]"
        />
        <Link
          to={`/read/${book.id}`}
          className={cn(buttonVariants(), "mt-2 h-11 self-start no-underline")}
        >
          {t("library.continue.resume")}
        </Link>
      </div>
    </section>
  );
}

/** DesktopLibrary's row of the Books opened lately; left out at phone width. */
function RecentBooks({ books }: { books: Book[] }) {
  return (
    <section aria-labelledby="recent-heading" className="hidden flex-col gap-4 md:flex">
      <h2
        id="recent-heading"
        className="m-0 font-display text-xl font-extrabold tracking-[-0.015em]"
      >
        {t("library.recent")}
      </h2>
      <ul className="m-0 grid list-none grid-cols-6 gap-[clamp(12px,1.8vw,24px)] p-0">
        {books.map((book) => (
          <li key={book.id}>
            <Link
              to={`/read/${book.id}`}
              className="group flex flex-col gap-2 rounded-sm text-ink no-underline"
            >
              <Cover book={book} />
              <span className="line-clamp-1 text-[13px] font-semibold group-hover:underline">
                {book.title}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LibraryHeader({ subtitle, action }: { subtitle?: string; action?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col">
        <h1 className="m-0 font-display text-[clamp(44px,7vw,60px)] leading-[0.95] font-extrabold tracking-[-0.03em]">
          {t("library.title")}
        </h1>
        {subtitle ? (
          <p className="mt-2.5 mb-0 font-hand text-2xl leading-[1.1] text-orange-ink">{subtitle}</p>
        ) : null}
        <Underline width={130} />
      </div>
      {action}
    </header>
  );
}

/** "Add books": a sheet offering the import options once the library has Books. */
function AddBooks() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        className="h-11"
        aria-expanded={open}
        aria-controls={open ? "add-books" : undefined}
        onClick={() => setOpen(true)}
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
        {t("library.addBooks")}
      </Button>
      {open ? (
        <Sheet
          id="add-books"
          title={t("library.addBooks")}
          closeLabel={t("library.closeAddBooks")}
          initialFocus="button:not([aria-label])"
          onClose={() => setOpen(false)}
        >
          <DropZone labelledBy="add-books-drop-heading" className="px-5 py-7">
            <div className="flex flex-col items-center gap-2">
              <h3
                id="add-books-drop-heading"
                className="m-0 font-display text-xl font-extrabold tracking-[-0.015em]"
              >
                {t("import.dropTitle")}
              </h3>
              <p className="m-0 text-sm leading-normal text-ink-2">{t("import.dropBody")}</p>
            </div>
          </DropZone>
        </Sheet>
      ) : null}
    </>
  );
}

/** DesktopLibraryEmpty: the empty shelf as a drop zone, with the import options. */
function EmptyLibrary() {
  return (
    <>
      <LibraryHeader subtitle={t("library.empty.subtitle")} />

      <DropZone labelledBy="drop-heading" className="gap-7 pt-11 pb-10">
        <EmptyShelf />
        <div className="flex flex-col items-center gap-2">
          <h2
            id="drop-heading"
            className="m-0 font-display text-[clamp(26px,4vw,34px)] font-extrabold tracking-[-0.02em]"
          >
            {t("library.empty.dropTitle")}
          </h2>
          <p className="m-0 max-w-[460px] text-base leading-normal text-ink-2">
            {t("library.empty.dropBody")}
          </p>
        </div>
      </DropZone>
      <p className="m-0 font-hand text-[21px] leading-[1.3] text-orange-ink">
        {t("library.empty.footnote")}
      </p>
    </>
  );
}

const SHELF_SLOTS = [0, 1, 2, 3, 4];
/** The middle slot carries the plus sign. */
const ADD_SLOT = 2;

function EmptyShelf() {
  return (
    <div
      aria-hidden="true"
      className="grid w-[min(100%,560px)] grid-cols-5 gap-[18px] border-b-4 border-ink pb-3.5"
    >
      {SHELF_SLOTS.map((slot) =>
        slot === ADD_SLOT ? (
          <div
            key={slot}
            className="flex aspect-[2/3] items-center justify-center rounded-sm border-2 border-dashed border-orange text-orange-ink"
          >
            <svg
              width="30"
              height="30"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </div>
        ) : (
          <div
            key={slot}
            className="aspect-[2/3] rounded-sm border-2 border-dashed border-line-drop"
          />
        ),
      )}
    </div>
  );
}
