import type { Book, FinishedBook, PlacedHighlight } from "@margin/core";
import { buttonVariants, cn } from "@margin/ui";
import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import { formatNumber, t, tPlural } from "../i18n/t";
import { useLibrary } from "../library-context";
import { AppShell, useDesktopLayout } from "./app-shell";
import { BandBackLink } from "./band-back-link";
import { Cover } from "./cover";
import { ExportNotesButton } from "./export-notes";
import { LibraryLoadError } from "./library-load-error";
import { COLOUR_LOOK, notesOfBook, placeLabel } from "./notes-and-highlights";
import { FavoriteButton, FavoritePill } from "./shelf";
import { Underline } from "./underline";

/**
 * The navigation state that shows the Finished screen: only marking a Book
 * Finished leaves it, so a later visit or a reload goes to Book detail instead.
 */
interface JustFinished {
  justFinished: true;
}

/** Where marking a Book Finished goes: the Finished screen, with the state that shows it. */
export function finishedScreen(bookId: string): { to: string; state: JustFinished } {
  return { to: `/book/${bookId}/finished`, state: { justFinished: true } };
}

/** Whether navigation state is the one marking a Book Finished leaves. */
function isJustFinished(state: unknown): state is JustFinished {
  return (
    typeof state === "object" &&
    state !== null &&
    "justFinished" in state &&
    state.justFinished === true
  );
}

/** The Finished book, as far as it has loaded; `missing` when the Book is Removed or unknown. */
type FinishedLoad =
  | { status: "loading" }
  | { status: "failed"; retrying: boolean }
  | { status: "missing" }
  | { status: "loaded"; finished: FinishedBook };

/**
 * `/book/:id/finished`: DesktopBookFinished, right after the reader marks a
 * Book Finished. Any other visit goes to Book detail, which sends a Removed or
 * unknown Book on to the library.
 */
export function FinishedView() {
  const { id = "" } = useParams();
  // Keyed, so another Book's screen starts from a fresh state.
  return <FinishedArrival key={id} bookId={id} />;
}

/** The Finished screen on arrival from marking the Book Finished; Book detail on any other visit. */
function FinishedArrival({ bookId }: { bookId: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  // Read once: the state is dropped from history at once, so going back to
  // this entry, or reloading it, finds none and goes to Book detail.
  const [arrived] = useState(() => isJustFinished(location.state));
  const stateLeft = isJustFinished(location.state);

  useEffect(() => {
    if (stateLeft) void navigate(location.pathname, { replace: true });
  }, [stateLeft, navigate, location.pathname]);

  if (!arrived) return <Navigate to={`/book/${bookId}`} replace />;
  return <FinishedOf bookId={bookId} />;
}

/** Reads the Finished book and shows it, or the failure; a Removed or unknown Book goes to the library. */
function FinishedOf({ bookId }: { bookId: string }) {
  const { library } = useLibrary();
  const [load, setLoad] = useState<FinishedLoad>({ status: "loading" });
  // Each read of the Finished book; a change (favorite) or a retry starts a new one.
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let cancelled = false;
    library
      .finishedBook(bookId)
      .then((finished) => {
        if (cancelled) return;
        setLoad(finished === null ? { status: "missing" } : { status: "loaded", finished });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        reportError(new Error(`Reading Finished Book ${bookId} failed`, { cause: error }));
        // A screen already shown stays; one never read says it failed.
        setLoad((current) =>
          current.status === "loaded" ? current : { status: "failed", retrying: false },
        );
      });
    return () => {
      cancelled = true;
    };
  }, [library, bookId, reads]);

  const refresh = useCallback(() => setReads((count) => count + 1), []);
  const retry = useCallback(() => {
    setLoad({ status: "failed", retrying: true });
    refresh();
  }, [refresh]);

  switch (load.status) {
    case "loading":
      return (
        <AppShell>
          <p role="status" className="sr-only">
            {t("finished.loading")}
          </p>
        </AppShell>
      );
    case "failed":
      return (
        <AppShell>
          <LibraryLoadError failure={{ retrying: load.retrying, retry }} level={1} />
        </AppShell>
      );
    case "missing":
      return <Navigate to="/library" replace />;
    case "loaded":
      return <FinishedPage finished={load.finished} onChange={refresh} />;
    default: {
      const _exhaustive: never = load;
      return _exhaustive;
    }
  }
}

/** A section heading on the Finished screen: the Featured note, Start something new. */
const SECTION_HEADING =
  "m-0 font-display text-[clamp(24px,3vw,30px)] leading-[1.1] font-extrabold tracking-[-0.02em]";

/**
 * `onChange` reads the Finished book again after the screen changed the Book.
 * On a phone (BookFinished) the counts and the Featured note sit in the band.
 */
function FinishedPage({ finished, onChange }: { finished: FinishedBook; onChange: () => void }) {
  const { library } = useLibrary();
  const desktop = useDesktopLayout();
  const { book, highlightCount, noteCount, featuredNote, somethingNew } = finished;
  const title = useRef<HTMLHeadingElement>(null);

  // Mark as finished leaves with its button: the focus starts at the title.
  useEffect(() => {
    title.current?.focus();
  }, []);

  const setFavorite = (favorite: boolean) => {
    // Shown once saved, as on the grid: the heart never claims what a reload would lose.
    library
      .setFavorite({ bookId: book.id, favorite })
      .then(onChange)
      .catch((error: unknown) =>
        reportError(new Error(`Changing Book ${book.id}'s favorite failed`, { cause: error })),
      );
  };

  if (!desktop) {
    return (
      <AppShell
        band={
          <FinishedBand
            book={book}
            titleRef={title}
            onFavorite={setFavorite}
            counts={<FinishedCounts highlightCount={highlightCount} noteCount={noteCount} />}
            featured={featuredNote === null ? null : <Featured highlight={featuredNote} />}
          />
        }
      >
        <div className={cn("grid gap-2.5", highlightCount === 0 ? "grid-cols-1" : "grid-cols-2")}>
          <ExportNotesButton
            scope={{ kind: "book", bookId: book.id }}
            label={t("finished.export")}
            shortLabel={t("finished.export.short")}
            exportable={highlightCount === 0 ? "none" : "some"}
            className="items-stretch"
            buttonClassName="h-[50px] rounded-lg"
          />
          {highlightCount === 0 ? null : (
            <Link
              to={notesOfBook(book.id)}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "h-[50px] rounded-lg no-underline",
              )}
            >
              {t("finished.seeInNotes")}
            </Link>
          )}
        </div>
        {somethingNew.length === 0 ? null : <SomethingNew books={somethingNew} />}
      </AppShell>
    );
  }

  return (
    <AppShell band={<FinishedBand book={book} titleRef={title} onFavorite={setFavorite} />}>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-5">
        <FinishedCounts highlightCount={highlightCount} noteCount={noteCount} />
        <div className="flex flex-wrap items-start gap-3">
          <ExportNotesButton
            scope={{ kind: "book", bookId: book.id }}
            label={t("finished.export")}
            exportable={highlightCount === 0 ? "none" : "some"}
            className="max-w-[300px]"
          />
          {highlightCount === 0 ? null : (
            <Link
              to={notesOfBook(book.id)}
              className="flex min-h-11 items-center px-2 text-[15px] font-bold text-orange-ink no-underline hover:text-ink hover:underline"
            >
              {t("finished.seeInNotes")}
            </Link>
          )}
        </div>
      </div>
      {featuredNote === null ? null : <Featured highlight={featuredNote} />}
      {somethingNew.length === 0 ? null : <SomethingNew books={somethingNew} />}
    </AppShell>
  );
}

/**
 * The forest band: the cover with its heart, "The end.", You finished {title},
 * the author. On a phone: a way back, the tilted cover beside the title, the
 * counts and the heart, and the Featured note under them.
 */
function FinishedBand({
  book,
  titleRef,
  onFavorite,
  counts = null,
  featured = null,
}: {
  book: Book;
  titleRef: Ref<HTMLHeadingElement>;
  onFavorite: (favorite: boolean) => void;
  /** Shown on a phone only: the counts under the title. */
  counts?: ReactNode;
  /** Shown on a phone only: the Featured note at the band's foot. */
  featured?: ReactNode;
}) {
  const desktop = useDesktopLayout();
  if (!desktop) {
    return (
      <section
        aria-labelledby="finished-title"
        className="on-forest flex flex-col gap-4 rounded-b-[28px] bg-forest px-6 pt-[calc(env(safe-area-inset-top)+12px)] pb-[30px] text-on-forest"
      >
        <BandBackLink icon="close" />
        <div className="flex items-start gap-[18px]">
          <div className="w-[84px] shrink-0 rotate-[5deg]">
            <Cover book={book} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h1
              ref={titleRef}
              id="finished-title"
              tabIndex={-1}
              className="m-0 flex flex-col gap-1 font-display text-[30px] leading-[1.05] font-extrabold tracking-[-0.02em] [overflow-wrap:break-word] focus:outline-none"
            >
              <span className="font-hand text-[26px] leading-none font-normal tracking-normal text-on-ink-2">
                {t("finished.theEnd")}
              </span>{" "}
              <span>{t("finished.title", { title: book.title })}</span>
            </h1>
            {counts}
            <div className="mt-2 flex">
              <FavoritePill book={book} onToggle={onFavorite} />
            </div>
          </div>
        </div>
        {featured}
      </section>
    );
  }
  return (
    <section
      aria-labelledby="finished-title"
      className="on-forest flex flex-wrap items-center gap-x-[clamp(24px,4vw,48px)] gap-y-7 rounded-[24px] bg-forest px-[clamp(20px,3.4vw,44px)] py-[clamp(24px,3.4vw,44px)] text-on-forest"
    >
      {/* The card's top is the cover's, so the heart sits on the cover's corner. */}
      <div className="relative w-[clamp(116px,16vw,168px)] shrink-0">
        <div className="rotate-3">
          <Cover book={book} />
        </div>
        <FavoriteButton book={book} onToggle={onFavorite} className="absolute -top-2 -right-2" />
      </div>
      <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-2">
        <h1
          ref={titleRef}
          id="finished-title"
          tabIndex={-1}
          className="m-0 flex flex-col gap-2 font-display text-[clamp(34px,5vw,54px)] focus:outline-none leading-[1.02] font-extrabold tracking-[-0.025em] text-balance [overflow-wrap:break-word]"
        >
          <span className="-rotate-2 self-start font-hand text-[clamp(30px,4vw,40px)] leading-none font-normal tracking-normal text-sw-butter">
            {t("finished.theEnd")}
          </span>{" "}
          <span>{t("finished.title", { title: book.title })}</span>
        </h1>
        {book.author === null ? null : (
          <p className="m-0 text-lg leading-snug text-on-forest-2">{book.author}</p>
        )}
      </div>
    </section>
  );
}

/** How many Highlights and Notes the Book has. */
function FinishedCounts({
  highlightCount,
  noteCount,
}: {
  highlightCount: number;
  noteCount: number;
}) {
  const desktop = useDesktopLayout();
  const counts = [
    { key: "finished.highlights", count: highlightCount },
    { key: "finished.notes", count: noteCount },
  ] as const;
  if (!desktop) {
    // One line under the title: "2 highlights, 1 note".
    return (
      <ul
        aria-label={t("finished.counts")}
        className="m-0 list-none p-0 text-sm text-on-forest-2 tabular-nums"
      >
        {counts.map(({ key, count }, index) => (
          <li key={key} className="inline">
            {formatNumber(count)} {tPlural({ key, count })}
            {index < counts.length - 1 ? ", " : null}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul aria-label={t("finished.counts")} className="m-0 flex list-none gap-x-8 gap-y-2 p-0">
      {counts.map(({ key, count }) => (
        <li key={key} className="flex items-baseline gap-2">
          <span className="font-display text-[clamp(30px,4vw,40px)] leading-none font-extrabold tabular-nums">
            {formatNumber(count)}
          </span>{" "}
          <span className="text-[15px] text-ink-2">{tPlural({ key, count })}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The Featured note set large over the passage it belongs to; a Book without
 * Notes shows its most recent Highlight's passage large instead.
 */
function Featured({ highlight }: { highlight: PlacedHighlight }) {
  const desktop = useDesktopLayout();
  const { colour, text, note, place } = highlight;
  if (!desktop) {
    // On the forest band: the passage, then the Note in hand over an orange stroke.
    return (
      <section aria-labelledby="featured-heading" className="mt-1.5">
        <h2 id="featured-heading" className="sr-only">
          {t(note === null ? "finished.featuredHighlight" : "finished.featuredNote")}
        </h2>
        <figure className="m-0 flex flex-col gap-2">
          <blockquote
            className={cn(
              "m-0 font-display whitespace-pre-line [overflow-wrap:break-word]",
              note === null
                ? "text-xl leading-[1.45] text-on-forest"
                : "text-[17px] leading-normal text-on-forest-2",
            )}
          >
            {text}
          </blockquote>
          {note === null ? null : (
            <>
              <p className="m-0 font-hand text-[25px] leading-[1.15] whitespace-pre-line text-on-forest [overflow-wrap:break-word]">
                {note}
              </p>
              <Underline width={200} />
            </>
          )}
        </figure>
      </section>
    );
  }
  return (
    <section aria-labelledby="featured-heading" className="flex flex-col gap-4">
      <h2 id="featured-heading" className={SECTION_HEADING}>
        {t(note === null ? "finished.featuredHighlight" : "finished.featuredNote")}
      </h2>
      <figure className="m-0 flex flex-col gap-5 rounded-[24px] border border-line bg-card px-[clamp(20px,3.4vw,44px)] py-[clamp(24px,3.4vw,40px)]">
        {note === null ? null : (
          <p className="m-0 -rotate-[0.6deg] font-hand text-[clamp(30px,4.4vw,44px)] leading-[1.1] whitespace-pre-line text-orange-ink [overflow-wrap:break-word]">
            {note}
          </p>
        )}
        <blockquote
          className={cn(
            "m-0 font-display whitespace-pre-line [overflow-wrap:break-word]",
            note === null
              ? "text-[clamp(24px,3.2vw,32px)] leading-[1.4]"
              : "text-[clamp(18px,2vw,21px)] leading-[1.55]",
          )}
        >
          <span
            className={cn(
              "rounded-[2px] px-0.5 py-px box-decoration-clone",
              COLOUR_LOOK[colour].tint,
            )}
          >
            {text}
          </span>
        </blockquote>
        {place === null ? null : (
          <figcaption className="text-sm text-ink-2">{placeLabel(place)}</figcaption>
        )}
      </figure>
    </section>
  );
}

/** Start something new: the New Books to open next, each opening its Book detail. */
function SomethingNew({ books }: { books: Book[] }) {
  const desktop = useDesktopLayout();
  return (
    <section
      aria-labelledby="something-new"
      className={cn("flex flex-col", desktop ? "gap-4" : "gap-3.5")}
    >
      <h2
        id="something-new"
        className={
          desktop
            ? SECTION_HEADING
            : "m-0 font-display text-[26px] leading-[1.1] font-extrabold tracking-[-0.015em]"
        }
      >
        {t("finished.somethingNew")}
      </h2>
      <ul
        className={cn(
          "m-0 grid max-w-[640px] list-none grid-cols-3 p-0",
          desktop ? "gap-[clamp(12px,2.4vw,28px)]" : "gap-3.5",
        )}
      >
        {books.map((book) => (
          <li key={book.id} className="min-w-0">
            <Link
              to={`/book/${book.id}`}
              className="group flex min-w-0 flex-col gap-2 rounded-sm text-ink no-underline"
            >
              <Cover book={book} />
              <span
                className={cn(
                  "font-bold group-hover:underline",
                  desktop ? "line-clamp-2 text-[15px] leading-[1.25]" : "truncate text-[13px]",
                )}
              >
                {book.title}
              </span>
              {book.author === null || !desktop ? null : (
                <span className="truncate text-sm text-ink-2">{book.author}</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
