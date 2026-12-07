import {
  browseShelf,
  CONTINUE_LIMIT,
  continueReading,
  SHELF_FILTERS,
  shelfCounts,
  type Book,
  type DeviceKind,
  type LastRead,
  type ShelfCounts,
  type ShelfFilter,
} from "@margin/core";
import {
  Button,
  buttonVariants,
  Chip,
  cn,
  SearchField,
  Skeleton,
  Toast,
  ToastDetail,
} from "@margin/ui";
import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { MessageKey } from "../i18n/en";
import { formatNumber, formatTimeAgo, t, tPlural } from "../i18n/t";
import { useLibrary, type ShelfLoad } from "../library-context";
import { signedInIn } from "../account-notice";
import { removedTitleIn } from "../removed-book";
import { FLOATING_TOAST, useToast } from "../use-toast";
import { AddBooksOptions, AddBooksSheet } from "./add-books";
import { AppShell, TITLE_HEADING, useDesktopLayout } from "./app-shell";
import { Cover } from "./cover";
import { DropZone, useEpubDrop, useEpubPicker } from "./drop-zone";
import { LibraryLoadError } from "./library-load-error";
import { BookProgress, PHONE_SHELF_GRID, Shelf, SHELF_GRID } from "./shelf";
import { Underline } from "./underline";

/** How many recent Books the row shows. */
const RECENT_LIMIT = 6;

export function LibraryView() {
  const { shelf, refresh } = useLibrary();

  // Read the shelf: the first time, and again after reading has changed Book
  // status and progress. A failure shows in `shelf`.
  useEffect(() => {
    void refresh().catch((error: unknown) => reportError(error));
  }, [refresh]);

  return (
    <AppShell>
      <ShelfContent shelf={shelf} />
      <RemovedToast />
      <AccountToast />
    </AppShell>
  );
}

/**
 * Confirms a Remove made on the Book's page, which comes back here naming the
 * Book. The name is then dropped from the history entry, so going back or
 * reloading doesn't confirm it again.
 */
function RemovedToast() {
  const location = useLocation();
  const navigate = useNavigate();
  const [removed, setRemoved] = useToast();
  const justRemoved = removedTitleIn(location.state);

  useEffect(() => {
    if (justRemoved === null) return;
    setRemoved(justRemoved);
    void navigate(location, { replace: true, state: null });
  }, [justRemoved, location, navigate, setRemoved]);

  return (
    <Toast className={FLOATING_TOAST}>
      {removed === null ? null : (
        <>
          <span>{t("book.removed", { title: removed })}</span>
          <ToastDetail>{t("book.removedDetail")}</ToastDetail>
        </>
      )}
    </Toast>
  );
}

/**
 * Confirms a sign-in completed by an emailed link, which comes here naming
 * the address; the notice is then dropped from the history entry.
 */
function AccountToast() {
  const location = useLocation();
  const navigate = useNavigate();
  const [message, setMessage] = useToast();
  const email = signedInIn(location.state);
  const arrived = email === null ? null : t("account.signedIn", { email });

  useEffect(() => {
    if (arrived === null) return;
    setMessage(arrived);
    void navigate(location, { replace: true, state: null });
  }, [arrived, location, navigate, setMessage]);

  return <Toast className={FLOATING_TOAST}>{message}</Toast>;
}

function ShelfContent({ shelf }: { shelf: ShelfLoad }) {
  switch (shelf.status) {
    case "loading":
      return <LibrarySkeleton />;
    case "failed":
      return <LibraryLoadError failure={shelf.failure} level={1} />;
    case "loaded":
      return (
        <>
          {shelf.books.length === 0 ? (
            <EmptyLibrary />
          ) : (
            <LoadedLibrary books={shelf.books} recent={shelf.recent} />
          )}
          {shelf.onOtherDevices.length > 0 ? <OtherDevices books={shelf.onOtherDevices} /> : null}
        </>
      );
    default: {
      const _exhaustive: never = shelf;
      return _exhaustive;
    }
  }
}

function LoadedLibrary({ books, recent }: { books: Book[]; recent: Book[] }) {
  const desktop = useDesktopLayout();
  const unfinished = useMemo(() => continueReading(recent), [recent]);
  const counts = useMemo(() => shelfCounts(books), [books]);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const addBooksToggle = useRef<HTMLButtonElement>(null);
  const closeAddBooks = () => {
    setAdding(false);
    addBooksToggle.current?.focus();
  };
  const [latest] = unfinished;
  return (
    <>
      <LibraryHeader
        subtitle={tPlural(
          { key: "library.summary", count: counts.all },
          { books: counts.all, reading: counts.reading },
        )}
        searchField={
          <SearchField
            aria-label={t("library.search")}
            placeholder={t("library.search.placeholder")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={
              desktop
                ? cn(HEADER_SEARCH, "[&_input]:h-(--header-control)")
                : "[&_input]:h-12 [&_input]:rounded-[12px]"
            }
          />
        }
        action={
          <Button
            ref={addBooksToggle}
            className={desktop ? HEADER_BUTTON : PHONE_ADD_BUTTON}
            aria-label={desktop ? undefined : t("library.addBooks")}
            aria-haspopup={desktop ? undefined : "dialog"}
            aria-expanded={adding}
            aria-controls={adding ? ADD_BOOKS_PANEL : undefined}
            onClick={() => setAdding((open) => !open)}
            onKeyDown={(event) => {
              if (!adding || event.key !== "Escape") return;
              event.preventDefault();
              closeAddBooks();
            }}
          >
            <svg
              aria-hidden="true"
              width={desktop ? 18 : 22}
              height={desktop ? 18 : 22}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={desktop ? 2.4 : 2.2}
              strokeLinecap="round"
              className={desktop ? "text-on-ink-2" : undefined}
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            {desktop ? t("library.addBooks") : null}
          </Button>
        }
      />
      {adding && desktop ? <AddBooksPanel onClose={closeAddBooks} /> : null}
      {adding && !desktop ? <AddBooksSheet id={ADD_BOOKS_PANEL} onClose={closeAddBooks} /> : null}
      {desktop && unfinished.length > 0 ? <ContinueReading books={unfinished} /> : null}
      {!desktop && latest ? <ContinueCard book={latest} /> : null}
      {desktop && recent.length > 0 ? <RecentBooks books={recent.slice(0, RECENT_LIMIT)} /> : null}
      <BrowseShelf books={books} counts={counts} search={search} />
    </>
  );
}

const ADD_BOOKS_PANEL = "add-books";
/** The header's search field, full width on a phone and up to 360 px beside the title. */
const HEADER_SEARCH = "min-w-[200px] grow basis-[360px] sm:grow-0";
const HEADER_BUTTON = "h-(--header-control) pr-5 pl-4 text-[15px]";
/** Main's round ink Add books button, beside the title on a phone. */
const PHONE_ADD_BUTTON = "mt-0.5 size-[50px] shrink-0 rounded-full p-0";

/**
 * DesktopStateLoading: the library's shape while its Books are read, so
 * nothing jumps when they appear. Shimmers, except under reduced motion.
 */
function LibrarySkeleton() {
  const desktop = useDesktopLayout();
  return (
    <>
      <p role="status" className="sr-only">
        {t("library.loading")}
      </p>
      <LibraryHeader
        subtitle={<Skeleton className="h-[1.1em] w-[8em]" />}
        searchField={
          <Skeleton
            className={desktop ? cn("h-(--header-control)", HEADER_SEARCH) : "h-12 rounded-[12px]"}
          />
        }
        action={
          <Skeleton
            className={
              desktop ? "h-(--header-control) w-[138px]" : "mt-0.5 size-[50px] rounded-full"
            }
          />
        }
      />
      {desktop ? <ContinueSkeleton /> : <PhoneContinueSkeleton />}
      <section aria-hidden="true" className="hidden flex-col gap-4 md:flex">
        <Skeleton className="h-7 w-[8em]" />
        <div className="grid grid-cols-6 gap-[clamp(12px,1.8vw,24px)]">
          {SKELETON_RECENT.map((slot) => (
            <div key={slot} className="flex flex-col gap-2">
              <CoverSkeleton />
              <Skeleton className="h-[19.5px] w-3/4" />
            </div>
          ))}
        </div>
      </section>
      <AllBooks
        aria-hidden="true"
        filters={
          <div
            data-testid="chips-skeleton"
            className={cn("flex gap-2", desktop ? "flex-wrap" : "overflow-hidden")}
          >
            {SKELETON_CHIPS.map((slot) => (
              <Skeleton key={slot} className="h-10 w-[84px] shrink-0 rounded-chip" />
            ))}
          </div>
        }
      >
        <div data-testid="grid-skeleton" className={desktop ? SHELF_GRID : PHONE_SHELF_GRID}>
          {SKELETON_GRID.map((slot) => (
            <div key={slot} className="flex flex-col gap-[9px]">
              <CoverSkeleton />
              <Skeleton className="h-[19px] w-[85%]" />
              <Skeleton className="h-[19px] w-[55%]" />
            </div>
          ))}
        </div>
      </AllBooks>
    </>
  );
}

/** DesktopStateLoading's forest band: as many placeholder Books as fit side by side. */
function ContinueSkeleton() {
  return (
    <ContinueBand data-testid="continue-skeleton" aria-hidden="true">
      {SKELETON_CONTINUE.map((slot) => (
        <li
          key={slot}
          className={cn(
            CONTINUE_ITEM,
            // One row of placeholders: as many as the band's grid fits side by side.
            slot === 1 && "hidden @min-[632px]:flex",
            slot === 2 && "hidden @min-[964px]:flex",
          )}
        >
          <Skeleton tone="forest" className={cn(CONTINUE_COVER, "rounded-cover")} />
          <div className={CONTINUE_TEXT}>
            <div className="flex h-[23px] items-center">
              <Skeleton tone="forest" className="h-[18px] w-4/5" />
            </div>
            <div className={cn(CONTINUE_LINE.author, "flex items-center")}>
              <Skeleton tone="forest" className="h-3 w-1/2" />
            </div>
            <div className={cn(CONTINUE_LINE.progress, "flex items-center")}>
              <Skeleton tone="forest" className="h-1.5 w-full" />
            </div>
            <div className={cn(CONTINUE_LINE.place, "flex items-center")}>
              <Skeleton tone="forest" className="h-3 w-3/5" />
            </div>
            <div className={cn(CONTINUE_LINE.lastRead, "flex items-center")}>
              <Skeleton tone="forest" className="h-3 w-2/5" />
            </div>
            <Skeleton tone="forest" className={cn(CONTINUE_RESUME, "w-[110px]")} />
          </div>
        </li>
      ))}
    </ContinueBand>
  );
}

/** Main's Continue reading card as a skeleton, in the loaded card's box. */
function PhoneContinueSkeleton() {
  return (
    <PhoneContinueShell
      data-testid="continue-skeleton"
      aria-hidden="true"
      cover={<Skeleton tone="forest" className="aspect-[2/3] w-full rounded-cover" />}
    >
      <div className="flex h-[25px] items-center">
        <Skeleton tone="forest" className="h-5 w-4/5" />
      </div>
      <div className="flex h-4 items-center">
        <Skeleton tone="forest" className="h-3 w-3/5" />
      </div>
      <div className="flex h-4 items-center">
        <Skeleton tone="forest" className="h-3 w-2/5" />
      </div>
      <div className="mt-1 flex h-4 items-center">
        <Skeleton tone="forest" className="h-1.5 w-full" />
      </div>
      <Skeleton tone="forest" className={PHONE_CONTINUE_RESUME} />
    </PhoneContinueShell>
  );
}

const SKELETON_CONTINUE = Array.from({ length: CONTINUE_LIMIT }, (_, slot) => slot);
const SKELETON_RECENT = Array.from({ length: RECENT_LIMIT }, (_, slot) => slot);
const SKELETON_CHIPS = [0, 1, 2, 3, 4];
const SKELETON_GRID = [0, 1, 2, 3, 4, 5, 6, 7];

function CoverSkeleton() {
  return <Skeleton className="aspect-[2/3] w-full rounded-cover" />;
}

/** A section heading on the library page: Continue reading, All books. */
const SECTION_HEADING =
  "m-0 font-display text-[clamp(28px,3.4vw,34px)] leading-[1.05] font-extrabold tracking-[-0.02em]";

/**
 * DesktopLibrary's forest band headed Continue reading: a list of opened Books
 * that aren't Finished, or their skeletons. Its grid fits as many side by side
 * as there is room for, so it is a size container for the skeleton's placeholders.
 */
function ContinueBand({ children, ...props }: ComponentProps<"section">) {
  return (
    <section
      {...props}
      aria-labelledby="continue-heading"
      className="on-forest flex flex-col gap-6 rounded-[24px] bg-forest px-[clamp(20px,3vw,32px)] pt-[clamp(22px,2.6vw,30px)] pb-[clamp(24px,3vw,32px)] text-on-forest"
    >
      <h2 id="continue-heading" className={SECTION_HEADING}>
        {t("library.continue")}
      </h2>
      <div className="@container">
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-x-8 gap-y-7 p-0">
          {children}
        </ul>
      </div>
    </section>
  );
}

/** One Book in the band: its cover beside the text, the same box loaded or as a skeleton. */
const CONTINUE_ITEM = "flex min-w-0 gap-[18px]";
const CONTINUE_COVER = "aspect-[2/3] w-24 shrink-0";
/**
 * The text column, as tall as its tallest content: a two-line title (2 × 23),
 * author (20), progress (4 + 16), place (16), last read (16), Resume (44) and
 * five 4 px gaps. A shorter title leaves the room above Resume, so every item
 * is one height, loaded or not.
 */
const CONTINUE_TEXT = "flex min-h-[182px] min-w-0 flex-1 flex-col gap-1";
/** The text column's lines below the title, each a fixed height. */
const CONTINUE_LINE = {
  author: "h-5",
  progress: "mt-1 h-4",
  place: "h-4",
  lastRead: "h-4",
} as const;
const CONTINUE_RESUME = "mt-auto h-11 self-start";
/** A slight turn for each cover in the band, as if set down by hand. */
const CONTINUE_TILTS = ["-rotate-4", "rotate-3", "-rotate-2"] as const;
type ContinueTilt = (typeof CONTINUE_TILTS)[number];

/** DesktopLibrary's All books: the heading with the filter chips beside it, over the grid. */
function AllBooks({
  filters,
  children,
  ...props
}: ComponentProps<"section"> & { filters: ReactNode }) {
  const desktop = useDesktopLayout();
  if (!desktop) {
    // Main: the chips in one row that scrolls sideways, over the grid; the heading only for screen readers.
    return (
      <section {...props} aria-labelledby="all-books-heading" className="flex flex-col gap-[22px]">
        <h2 id="all-books-heading" className="sr-only">
          {t("library.allBooks")}
        </h2>
        {filters}
        {children}
      </section>
    );
  }
  return (
    <section {...props} aria-labelledby="all-books-heading" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="all-books-heading" className={cn(SECTION_HEADING, "mr-auto")}>
          {t("library.allBooks")}
        </h2>
        {filters}
      </div>
      {children}
    </section>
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

/** The grid, narrowed by one filter chip and the header's search by title or author. */
function BrowseShelf({
  books,
  counts,
  search,
}: {
  books: Book[];
  counts: ShelfCounts;
  search: string;
}) {
  const desktop = useDesktopLayout();
  const [filter, setFilter] = useState<ShelfFilter>("all");
  const shown = useMemo(() => browseShelf({ books, filter, search }), [books, filter, search]);
  // No favorites at all says how to add one, even mid-search.
  const noFavorites = filter === "favorites" && counts.favorites === 0;
  const empty: MessageKey =
    search.trim() === "" || noFavorites ? FILTER_EMPTY[filter] : "library.noMatch";

  return (
    <AllBooks
      filters={
        <div
          role="group"
          aria-label={t("library.filters")}
          className={cn(
            "flex gap-2",
            // On a phone one row, scrolling sideways out to the window's edges.
            desktop
              ? "flex-wrap"
              : "-mx-5 -my-1 scroll-px-5 overflow-x-auto px-5 py-1 [scrollbar-width:none]",
          )}
        >
          {SHELF_FILTERS.map((option) => (
            <Chip
              key={option}
              selected={option === filter}
              onClick={() => setFilter(option)}
              // In the phone's sideways row, a chip Tab reaches comes fully into view, its
              // focus ring too (the row's scroll padding; focusing alone leaves it at the edge).
              onFocus={
                desktop
                  ? undefined
                  : (event) =>
                      event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" })
              }
              className="shrink-0"
            >
              {t(FILTER_LABELS[option])}{" "}
              <span
                className={cn(
                  "text-[13px] font-medium tabular-nums",
                  option === filter ? "text-on-ink-2" : "text-ink-2",
                )}
              >
                {formatNumber(counts[option])}
              </span>
            </Chip>
          ))}
        </div>
      }
    >
      {shown.length > 0 ? <Shelf books={shown} layout={desktop ? "desktop" : "phone"} /> : null}
      {/* Always in the page, so screen readers hear the message when it appears. */}
      <div role="status">
        {shown.length === 0 ? (
          <p className="my-7 text-center font-hand text-2xl leading-[1.3] text-ink-2">{t(empty)}</p>
        ) : null}
      </div>
    </AllBooks>
  );
}

/**
 * On your other Devices: the Books Not on this Device that another of the
 * Account's Devices holds, below All books. Each has its Generated cover,
 * title, author and progress, and Import to read, which opens the file
 * picker; none opens a Book page, there being nothing here to read.
 */
function OtherDevices({ books }: { books: Book[] }) {
  const desktop = useDesktopLayout();
  const { take } = useEpubDrop();
  const { picker, choose } = useEpubPicker(take);
  return (
    <section aria-labelledby="other-devices-heading" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="other-devices-heading" className={SECTION_HEADING}>
          {t("library.otherDevices")}
        </h2>
        <p className="m-0 text-[15px] leading-normal text-ink-2">
          {t("library.otherDevices.note")}
        </p>
      </div>
      {picker}
      <ul
        aria-labelledby="other-devices-heading"
        className={cn("m-0 list-none p-0", desktop ? SHELF_GRID : PHONE_SHELF_GRID)}
      >
        {books.map((book) => (
          <li key={book.id}>
            <OtherDeviceBook book={book} onImport={choose} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One Book in On your other Devices: its card over Import to read. */
function OtherDeviceBook({ book, onImport }: { book: Book; onImport: () => void }) {
  const titleId = `other-device-${book.id}`;
  return (
    <div className="flex min-w-0 flex-col gap-[9px]">
      <Cover book={book} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <h3
          id={titleId}
          className="m-0 truncate font-ui text-[15px] leading-[1.25] font-bold text-ink"
        >
          {book.title}
        </h3>
        {book.author ? (
          <p className="m-0 truncate text-sm leading-snug text-ink-2">{book.author}</p>
        ) : null}
      </div>
      <BookProgress book={book} tone="paper" />
      <Button
        variant="outline"
        aria-describedby={titleId}
        onClick={onImport}
        className="h-11 self-start px-4 text-[15px]"
      >
        {t("library.otherDevices.import")}
      </Button>
    </div>
  );
}

/** The Books opened last and not Finished, each where its reader left it, one click from reading on. */
function ContinueReading({ books }: { books: Book[] }) {
  return (
    <ContinueBand>
      {books.map((book, index) => (
        <ContinueItem key={book.id} book={book} tilt={CONTINUE_TILTS[index]} />
      ))}
    </ContinueBand>
  );
}

/** One Book in the band; `tilt` is left out past the third, which the band never holds. */
function ContinueItem({ book, tilt }: { book: Book; tilt: ContinueTilt | undefined }) {
  const page = book.progress?.page ?? 1;
  const chapter = book.progress?.chapter ?? null;
  const titleId = `continue-${book.id}`;
  return (
    <li className={CONTINUE_ITEM}>
      <div className={cn(CONTINUE_COVER, tilt)}>
        <Cover book={book} />
      </div>
      <div className={CONTINUE_TEXT}>
        <p
          id={titleId}
          className="m-0 line-clamp-2 font-display text-xl leading-[23px] font-extrabold tracking-[-0.01em]"
        >
          {book.title}
        </p>
        {/* Kept when there is no author, so the item stays one height. */}
        <p className={cn(CONTINUE_LINE.author, "m-0 truncate text-sm leading-5 text-on-forest-2")}>
          {book.author}
        </p>
        <BookProgress book={book} tone="forest" className={CONTINUE_LINE.progress} />
        <p
          className={cn(
            CONTINUE_LINE.place,
            "m-0 truncate text-[13px] leading-4 text-on-forest-2 tabular-nums",
          )}
        >
          {chapter === null
            ? t("library.continue.page", { page, pageCount: book.pageCount })
            : t("library.continue.chapterPage", { chapter, page, pageCount: book.pageCount })}
        </p>
        {/* Kept when it hasn't been read yet, so the item stays one height. */}
        <p
          className={cn(
            CONTINUE_LINE.lastRead,
            "m-0 truncate text-[13px] leading-4 text-on-forest-2",
          )}
        >
          {book.lastRead ? lastReadText(book.lastRead) : null}
        </p>
        <Link
          to={`/read/${book.id}`}
          aria-describedby={titleId}
          className={cn(
            buttonVariants({ variant: "cream" }),
            CONTINUE_RESUME,
            "px-[22px] font-hand text-[21px] font-normal no-underline",
          )}
        >
          {t("library.continue.resume")}
        </Link>
      </div>
    </li>
  );
}

/**
 * Main's Continue reading card, loaded or as a skeleton: the cover beside a
 * text column headed Continue reading. The column is as tall as its tallest
 * content (a two-line title and the last-read line), so the card is one
 * height whatever the Book, and its skeleton holds the same box.
 */
function PhoneContinueShell({
  cover,
  children,
  ...props
}: ComponentProps<"section"> & { cover: ReactNode }) {
  return (
    <section
      {...props}
      aria-labelledby="continue-heading"
      className="on-forest flex gap-[18px] rounded-[22px] bg-forest pt-5 pr-[18px] pb-[18px] pl-5 text-on-forest"
    >
      <div className="mt-1 w-24 shrink-0">{cover}</div>
      {/* Label 16, title 2 × 25, place, last read and progress 16 each, Resume 46, six 6 px gaps and 4 above progress. */}
      <div className="flex min-h-[194px] min-w-0 flex-1 flex-col gap-1.5">
        <h2
          id="continue-heading"
          className="m-0 h-4 text-[13px] leading-4 font-medium text-on-forest-2"
        >
          {t("library.continue")}
        </h2>
        {children}
      </div>
    </section>
  );
}

const PHONE_CONTINUE_LINE = "m-0 h-4 truncate text-[13px] leading-4 text-on-forest-2";
const PHONE_CONTINUE_RESUME = "mt-auto h-[46px] self-stretch";

/** Main's Continue reading card: the unfinished Book opened last, where its reader left it, and Resume. */
function ContinueCard({ book }: { book: Book }) {
  const page = book.progress?.page ?? 1;
  const chapter = book.progress?.chapter ?? null;
  const titleId = `continue-${book.id}`;
  return (
    <PhoneContinueShell
      cover={
        <div className="-rotate-4">
          <Cover book={book} />
        </div>
      }
    >
      <p
        id={titleId}
        className="m-0 line-clamp-2 font-display text-[23px] leading-[25px] font-extrabold tracking-[-0.01em] [overflow-wrap:anywhere]"
      >
        {book.title}
      </p>
      <p className={cn(PHONE_CONTINUE_LINE, "tabular-nums")}>
        {chapter === null
          ? t("library.continue.page", { page, pageCount: book.pageCount })
          : t("library.continue.chapterPage", { chapter, page, pageCount: book.pageCount })}
      </p>
      {/* Kept when it hasn't been read yet, so the card stays one height. */}
      <p className={PHONE_CONTINUE_LINE}>{book.lastRead ? lastReadText(book.lastRead) : null}</p>
      <BookProgress book={book} tone="forest" className="mt-1 h-4" />
      <Link
        to={`/read/${book.id}`}
        aria-describedby={titleId}
        className={cn(
          buttonVariants({ variant: "cream" }),
          PHONE_CONTINUE_RESUME,
          "font-hand text-[22px] font-normal no-underline",
        )}
      >
        {t("library.continue.resume")}
      </Link>
    </PhoneContinueShell>
  );
}

/** Which Device a Book was last read on, as the band says it. */
const READ_ON: Record<DeviceKind, MessageKey> = {
  phone: "library.continue.lastRead.phone",
  tablet: "library.continue.lastRead.tablet",
  computer: "library.continue.lastRead.computer",
};

/** Where and when a Book was last read, such as "On your phone, 2 hours ago". */
function lastReadText({ at, on }: LastRead): string {
  const when = formatTimeAgo({ at, now: Date.now() });
  switch (on.kind) {
    case "this-device":
      return t("library.continue.lastRead.here", { when });
    case "other-device":
      return t(on.deviceKind ? READ_ON[on.deviceKind] : "library.continue.lastRead.elsewhere", {
        when,
      });
    default: {
      const _exhaustive: never = on;
      return _exhaustive;
    }
  }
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

/**
 * DesktopLibrary's header: the title over a hand-lettered summary, then search
 * and the main action, wrapping under the title on a narrow window.
 */
function LibraryHeader({
  subtitle,
  searchField,
  action,
  phoneUnderline = 170,
}: {
  subtitle?: ReactNode;
  searchField?: ReactNode;
  action?: ReactNode;
  /** The stroke's width under the summary on a phone: shorter under "No books yet". */
  phoneUnderline?: number;
}) {
  const desktop = useDesktopLayout();
  if (!desktop) {
    // Main and LibraryEmpty: the title with the round action beside it, search under them.
    return (
      <header className="flex flex-col gap-[22px]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <h1 className={cn(TITLE_HEADING, "text-[46px] leading-none [overflow-wrap:anywhere]")}>
              {t("library.title")}
            </h1>
            {subtitle ? (
              <div className="mt-2 font-hand text-[22px] leading-[1.1] text-orange-ink">
                {subtitle}
              </div>
            ) : null}
            <Underline width={phoneUnderline} />
          </div>
          {action}
        </div>
        {searchField}
      </header>
    );
  }
  return (
    // Search and the main action stand at one height, --header-control.
    <header className="flex flex-wrap items-end gap-4 [--header-control:46px]">
      <div className="mr-auto flex min-w-0 flex-col">
        <h1 className={TITLE_HEADING}>{t("library.title")}</h1>
        {subtitle ? (
          <div className="mt-2.5 font-hand text-2xl leading-[1.1] text-orange-ink">{subtitle}</div>
        ) : null}
        <Underline width={130} />
      </div>
      {searchField}
      {action}
    </header>
  );
}

/**
 * Add books, opened under the header: drop .epub files on it or choose them.
 * Escape closes it and hands focus back to the toggle.
 */
function AddBooksPanel({ onClose }: { onClose: () => void }) {
  return (
    <div
      id={ADD_BOOKS_PANEL}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose();
      }}
    >
      <DropZone
        labelledBy="add-books-drop-heading"
        chooseVariant="outline"
        className="gap-4 rounded-[18px] px-6 py-9"
      >
        <div className="flex flex-col items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex size-[54px] items-center justify-center rounded-[14px] bg-hl-blush text-ink"
          >
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z" />
              <path d="M14 3v4h4M12 11v6M9 14l3-3 3 3" />
            </svg>
          </span>
          <h2
            id="add-books-drop-heading"
            className="m-0 font-display text-[26px] font-extrabold tracking-[-0.015em]"
          >
            {t("import.dropTitle")}
          </h2>
          <p className="m-0 max-w-[440px] text-[15px] leading-normal text-balance text-ink-2">
            {t("import.dropBody")}
          </p>
        </div>
      </DropZone>
    </div>
  );
}

/** DesktopLibraryEmpty: the empty shelf as a drop zone, with the import options. */
function EmptyLibrary() {
  const desktop = useDesktopLayout();
  if (!desktop) return <PhoneEmptyLibrary />;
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

/** LibraryEmpty: a shelf of three empty slots over the ways to add books. */
function PhoneEmptyLibrary() {
  return (
    <>
      <LibraryHeader subtitle={t("library.empty.subtitle")} phoneUnderline={120} />
      <div aria-hidden="true" className="grid grid-cols-3 gap-3.5 border-b-[3px] border-ink pb-3.5">
        {[0, 1, 2].map((slot) => (
          <div
            key={slot}
            className="flex aspect-[2/3] items-center justify-center rounded-sm border-2 border-dashed border-line-drop text-orange-ink"
          >
            {slot === 1 ? <PlusIcon size={28} /> : null}
          </div>
        ))}
      </div>
      <section aria-labelledby="add-books-heading" className="flex flex-col">
        <h2
          id="add-books-heading"
          className="m-0 mb-2.5 font-display text-[26px] font-extrabold tracking-[-0.015em]"
        >
          {t("library.addBooks")}
        </h2>
        <AddBooksOptions />
      </section>
    </>
  );
}

function PlusIcon({ size }: { size: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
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
            className="flex aspect-[2/3] items-center justify-center rounded-cover border-2 border-dashed border-orange text-orange-ink"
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
            className="aspect-[2/3] rounded-cover border-2 border-dashed border-line-drop"
          />
        ),
      )}
    </div>
  );
}
