import type { Book, BookDetail, BookStatus, OpenAt } from "@margin/core";
import { Button, buttonVariants, cn } from "@margin/ui";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import type { MessageKey } from "../i18n/en";
import { formatNumber, t, tPlural } from "../i18n/t";
import { useLibrary } from "../library-context";
import { removedBookState } from "../removed-book";
import { AppShell, useDesktopLayout } from "./app-shell";
import { BandBackLink } from "./band-back-link";
import { Cover } from "./cover";
import { finishedScreen } from "./finished";
import { LibraryLoadError } from "./library-load-error";
import { COLOUR_LOOK, HighlightCard, notesOfBook } from "./notes-and-highlights";
import { readerAt } from "./reader";
import { BookProgress, FavoriteButton, FavoritePill } from "./shelf";

/** The Book detail, as far as it has loaded; `missing` when the Book is Removed or unknown. */
type DetailLoad =
  | { status: "loading" }
  | { status: "failed"; retrying: boolean }
  | { status: "missing" }
  | { status: "loaded"; detail: BookDetail };

/** `/book/:id`: DesktopBookDetail, or BookDetail on a phone. A Removed or unknown Book goes back to the library. */
export function BookDetailView() {
  const { id = "" } = useParams();
  // Keyed, so another Book's page starts from a fresh state.
  return <BookDetailOf key={id} bookId={id} />;
}

function BookDetailOf({ bookId }: { bookId: string }) {
  const { library } = useLibrary();
  const [load, setLoad] = useState<DetailLoad>({ status: "loading" });
  // Each read of the Book detail; a change (favorite, Mark as finished) or a retry starts a new one.
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let cancelled = false;
    library
      .bookDetail(bookId)
      .then((detail) => {
        if (cancelled) return;
        setLoad(detail === null ? { status: "missing" } : { status: "loaded", detail });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        reportError(new Error(`Reading Book ${bookId}'s detail failed`, { cause: error }));
        // A page already shown stays; one never read says it failed.
        setLoad((current) =>
          current.status === "loaded" ? current : { status: "failed", retrying: false },
        );
      });
    return () => {
      cancelled = true;
    };
  }, [library, bookId, reads]);

  const refresh = useCallback(() => setReads((count) => count + 1), []);

  // Read it again when Sync brings a Highlight or Note in this Book from
  // another Device; a Book taking the id the Account knows it by (the same
  // file imported on another Device) shows under it.
  const navigate = useNavigate();
  useEffect(
    () =>
      library.onSyncedChanges((changes) => {
        const renamed = changes.find(
          (change) => change.kind === "book-id-changed" && change.from === bookId,
        );
        if (renamed?.kind === "book-id-changed") {
          void navigate(`/book/${renamed.to}`, { replace: true });
          return;
        }
        if (changes.some((change) => change.kind === "highlight" && change.bookId === bookId)) {
          refresh();
        }
      }),
    [library, bookId, refresh, navigate],
  );
  const retry = useCallback(() => {
    setLoad({ status: "failed", retrying: true });
    refresh();
  }, [refresh]);

  switch (load.status) {
    case "loading":
      return (
        <AppShell>
          <p role="status" className="sr-only">
            {t("bookDetail.loading")}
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
      return <BookDetailPage detail={load.detail} onChange={refresh} />;
    default: {
      const _exhaustive: never = load;
      return _exhaustive;
    }
  }
}

/** The main button's label and where it opens the Book, by Book status. */
const MAIN_ACTION: Record<BookStatus, { label: MessageKey; at: OpenAt }> = {
  NEW: { label: "bookDetail.start", at: { kind: "reading-position" } },
  READING: { label: "bookDetail.continue", at: { kind: "reading-position" } },
  // Read again opens the first Screen; only a Page turn makes the Book Reading again.
  FINISHED: { label: "bookDetail.readAgain", at: { kind: "start" } },
};

/** A section heading on the Book page: Your highlights, Contents. */
const SECTION_HEADING =
  "m-0 font-display text-[clamp(24px,3vw,30px)] leading-[1.1] font-extrabold tracking-[-0.02em]";

/**
 * `onChange` reads the Book detail again after the page changed the Book. A
 * phone leaves out the Contents (the reader's Contents sheet has them).
 */
function BookDetailPage({ detail, onChange }: { detail: BookDetail; onChange: () => void }) {
  const { library } = useLibrary();
  const desktop = useDesktopLayout();
  const navigate = useNavigate();
  const { book, chapters, highlightCount, latestHighlights } = detail;

  const markFinished = () => {
    library
      .markFinished(book.id)
      .then(() => {
        const { to, state } = finishedScreen(book.id);
        return navigate(to, { state });
      })
      .catch((error: unknown) =>
        reportError(new Error(`Marking Book ${book.id} finished failed`, { cause: error })),
      );
  };

  const setFavorite = (favorite: boolean) => {
    // Shown once saved, as on the grid: the heart never claims what a reload would lose.
    library
      .setFavorite({ bookId: book.id, favorite })
      .then(onChange)
      .catch((error: unknown) =>
        reportError(new Error(`Changing Book ${book.id}'s favorite failed`, { cause: error })),
      );
  };

  return (
    <AppShell band={<BookBand book={book} onFavorite={setFavorite} />}>
      <BookCounts
        chapterCount={chapters.length}
        pageCount={book.pageCount}
        highlightCount={highlightCount}
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))] items-start gap-x-12 gap-y-10">
        <section
          aria-labelledby="your-highlights"
          className={cn("flex min-w-0 flex-col", desktop ? "gap-4" : "gap-3.5")}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="your-highlights" className={desktop ? SECTION_HEADING : PHONE_SECTION_HEADING}>
              {t("bookDetail.yourHighlights")}
            </h2>
            {highlightCount === 0 ? null : (
              <Link
                to={notesOfBook(book.id)}
                className="flex min-h-11 items-center text-[15px] font-bold text-orange-ink no-underline hover:text-ink hover:underline"
              >
                {t("bookDetail.allNotes")}
              </Link>
            )}
          </div>
          {latestHighlights.length === 0 ? (
            <p className="m-0 font-hand text-[21px] leading-[1.3] text-ink-2">
              {t("bookDetail.noHighlights")}
            </p>
          ) : desktop ? (
            <ul className="m-0 flex list-none flex-col gap-4 p-0">
              {latestHighlights.map((highlight) => (
                <li key={highlight.id} className="flex">
                  <HighlightCard bookId={book.id} removed={false} highlight={highlight} />
                </li>
              ))}
            </ul>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
              {latestHighlights.map((highlight) => (
                <li key={highlight.id}>
                  <PassageWithNote highlight={highlight} />
                </li>
              ))}
            </ul>
          )}
        </section>
        {desktop ? <BookContents bookId={book.id} chapters={chapters} /> : null}
      </div>
      <BookActions
        book={book}
        highlightCount={highlightCount}
        onMarkFinished={book.status === "FINISHED" ? null : markFinished}
      />
    </AppShell>
  );
}

/** A section heading on a phone's Book page. */
const PHONE_SECTION_HEADING =
  "m-0 font-display text-2xl leading-[1.1] font-extrabold tracking-[-0.015em]";

/** A Highlight on a phone's Book page: its passage in its colour, its Note in hand under it. */
function PassageWithNote({ highlight }: { highlight: BookDetail["latestHighlights"][number] }) {
  const { colour, text, note } = highlight;
  return (
    <>
      <blockquote className="m-0 font-display text-[17px] leading-[1.55] whitespace-pre-line">
        <span
          className={cn(
            "rounded-[2px] px-0.5 py-px box-decoration-clone",
            COLOUR_LOOK[colour].tint,
          )}
        >
          {text}
        </span>
      </blockquote>
      {note === null ? null : (
        <p className="m-0 mt-1 font-hand text-xl leading-[1.2] whitespace-pre-line text-orange-ink">
          {note}
        </p>
      )}
    </>
  );
}

/**
 * The forest band: the cover with its heart, title, author, where the reader
 * is, progress and the hand-lettered main button.
 */
function BookBand({ book, onFavorite }: { book: Book; onFavorite: (favorite: boolean) => void }) {
  const desktop = useDesktopLayout();
  const page = book.progress?.page ?? 1;
  const chapter = book.progress?.chapter ?? null;
  const place =
    chapter === null
      ? t("library.continue.page", { page, pageCount: book.pageCount })
      : t("library.continue.chapterPage", { chapter, page, pageCount: book.pageCount });
  if (!desktop) {
    return (
      <section
        aria-labelledby="book-title"
        className="on-forest flex flex-col gap-[18px] rounded-b-[28px] bg-forest px-5 pt-[calc(env(safe-area-inset-top)+12px)] pb-[26px] text-on-forest"
      >
        <BandBackLink icon="back" />
        <div className="flex items-end gap-5">
          <div className="w-[124px] shrink-0 -rotate-4">
            <Cover book={book} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 pb-1">
            <h1
              id="book-title"
              className="m-0 font-display text-[30px] leading-[1.05] font-extrabold tracking-[-0.02em] [overflow-wrap:break-word]"
            >
              {book.title}
            </h1>
            {book.author === null ? null : (
              <p className="m-0 text-[15px] text-on-forest-2">{book.author}</p>
            )}
            <div className="mt-1.5 flex">
              <FavoritePill book={book} onToggle={onFavorite} />
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <p className="m-0 text-sm text-on-forest-2 tabular-nums">{place}</p>
          <BookProgress book={book} tone="forest" />
        </div>
        <MainAction book={book} className="h-[54px] rounded-lg" />
      </section>
    );
  }
  return (
    <section
      aria-labelledby="book-title"
      className="on-forest flex flex-wrap items-center gap-x-[clamp(24px,4vw,48px)] gap-y-7 rounded-[24px] bg-forest px-[clamp(20px,3.4vw,44px)] py-[clamp(24px,3.4vw,44px)] text-on-forest"
    >
      {/* The card's top is the cover's, so the heart sits on the cover's corner. */}
      <div className="relative w-[clamp(132px,20vw,200px)] shrink-0">
        <div className="-rotate-2">
          <Cover book={book} />
        </div>
        <FavoriteButton book={book} onToggle={onFavorite} className="absolute -top-2 -right-2" />
      </div>
      <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-2">
        <h1
          id="book-title"
          className="m-0 font-display text-[clamp(34px,5vw,54px)] leading-[1.02] font-extrabold tracking-[-0.025em] text-balance [overflow-wrap:break-word]"
        >
          {book.title}
        </h1>
        {book.author === null ? null : (
          <p className="m-0 text-lg leading-snug text-on-forest-2">{book.author}</p>
        )}
        <p className="m-0 mt-4 text-[15px] leading-5 text-on-forest-2 tabular-nums">{place}</p>
        <BookProgress book={book} tone="forest" className="max-w-[440px]" />
        <MainAction book={book} className="mt-5 self-start" />
      </div>
    </section>
  );
}

function MainAction({ book, className }: { book: Book; className: string }) {
  switch (book.kind) {
    case "epub": {
      const main = MAIN_ACTION[book.status];
      return (
        <Link
          to={readerAt({ bookId: book.id, at: main.at })}
          className={cn(
            buttonVariants({ variant: "cream", size: "hand" }),
            "no-underline",
            className,
          )}
        >
          {t(main.label)}
        </Link>
      );
    }
    case "pdf":
      return <CantRead reason="book.noPdfReader" />;
    case "unsupported":
      return <CantRead reason="book.unsupported" />;
    default: {
      const _exhaustive: never = book;
      return _exhaustive;
    }
  }
}

/** Why a Book can't be read, in place of the action that would read it. */
function CantRead({ reason }: { reason: MessageKey }) {
  return <p className="m-0 text-[17px] leading-snug font-bold">{t(reason)}</p>;
}

/** How many chapters, Pages and Highlights the Book has. */
function BookCounts({
  chapterCount,
  pageCount,
  highlightCount,
}: {
  chapterCount: number;
  pageCount: number;
  highlightCount: number;
}) {
  const desktop = useDesktopLayout();
  const counts = [
    { key: "bookDetail.chapters", count: chapterCount },
    { key: "bookDetail.pages", count: pageCount },
    { key: "bookDetail.highlights", count: highlightCount },
  ] as const;
  return (
    <ul
      aria-label={t("bookDetail.counts")}
      className={cn(
        "m-0 grid list-none grid-cols-3 p-0",
        // On a phone, plain figures over a rule.
        desktop ? "gap-[clamp(8px,2vw,20px)]" : "gap-3 border-b border-line pb-5",
      )}
    >
      {counts.map(({ key, count }) => (
        <li
          key={key}
          className={cn(
            "flex min-w-0 flex-col",
            desktop && "rounded-[18px] border border-line bg-card px-[clamp(12px,2vw,22px)] py-4",
          )}
        >
          <span
            className={cn(
              "font-display leading-none font-extrabold tabular-nums",
              desktop ? "text-[clamp(26px,4vw,38px)]" : "text-[28px]",
            )}
          >
            {formatNumber(count)}
          </span>{" "}
          <span className={cn("text-ink-2", desktop ? "mt-1.5 text-sm" : "mt-1 text-[13px]")}>
            {tPlural({ key, count })}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The Book's contents, each chapter with its start Page, opening the reader there. */
function BookContents({ bookId, chapters }: { bookId: string; chapters: BookDetail["chapters"] }) {
  return (
    <section aria-labelledby="book-contents" className="flex min-w-0 flex-col gap-4">
      <h2 id="book-contents" className={SECTION_HEADING}>
        {t("bookDetail.contents")}
      </h2>
      {chapters.length === 0 ? (
        <p className="m-0 text-[15px] text-ink-2">{t("contents.noChapters")}</p>
      ) : (
        <ol className="m-0 list-none border-t border-line p-0">
          {chapters.map((chapter, index) => (
            <li key={`${index}-${chapter.page}`} className="border-b border-line-soft">
              <Link
                to={readerAt({ bookId, at: { kind: "chapter", chapter: index + 1 } })}
                className="flex min-h-11 items-center gap-3 rounded-sm py-2 pr-2 text-[15px] text-ink no-underline hover:bg-hover"
                style={{ paddingInlineStart: `${8 + Math.min(chapter.depth, 3) * 16}px` }}
              >
                <span className="min-w-0 flex-1 [overflow-wrap:break-word]">
                  {chapter.title || t("contents.untitled")}
                </span>
                <span className="shrink-0 text-sm text-ink-2 tabular-nums">
                  {t("contents.page", { page: chapter.page })}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** How Remove from library is going: not asked, asking to confirm, or removing. */
type Removal = "idle" | "confirming" | "removing";

/**
 * Mark as finished (left out once the Book is Finished) and Remove from
 * library, which asks inline before it removes: in place of both on a desktop
 * window, of Remove alone on a phone.
 */
function BookActions({
  book,
  highlightCount,
  onMarkFinished,
}: {
  book: Book;
  highlightCount: number;
  onMarkFinished: (() => void) | null;
}) {
  const { library } = useLibrary();
  const navigate = useNavigate();
  const desktop = useDesktopLayout();
  const [removal, setRemoval] = useState<Removal>("idle");
  const removeButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  // Set by Keep it: the focus goes back to Remove from library.
  const kept = useRef(false);
  const questionId = useId();
  const asking = removal !== "idle";

  useEffect(() => {
    if (asking) {
      keepButton.current?.focus();
    } else if (kept.current) {
      kept.current = false;
      removeButton.current?.focus();
    }
  }, [asking]);

  const keep = () => {
    kept.current = true;
    setRemoval("idle");
  };

  const remove = () => {
    setRemoval("removing");
    library
      .remove(book.id)
      .then(() => navigate("/library", { state: removedBookState(book.title) }))
      .catch((error: unknown) => {
        // Nothing was removed: the confirm stays, to try again.
        reportError(new Error(`Removing Book ${book.id} failed`, { cause: error }));
        setRemoval("confirming");
      });
  };

  const confirm = (
    <div
      role="group"
      aria-labelledby={questionId}
      className={cn(
        "flex flex-col border-[1.5px] border-danger",
        desktop
          ? "gap-4 rounded-[18px] bg-card px-[clamp(16px,2.4vw,24px)] py-5"
          : "gap-3 rounded-xl p-3.5",
      )}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || removal === "removing") return;
        event.preventDefault();
        keep();
      }}
    >
      <p
        id={questionId}
        className={cn("m-0", desktop ? "text-[17px] leading-normal" : "text-[15px] leading-[1.45]")}
      >
        <strong>{t("bookDetail.removeConfirm", { title: book.title })}</strong>
        {highlightCount === 0
          ? null
          : ` ${tPlural({ key: "bookDetail.removeKeeps", count: highlightCount }, { count: highlightCount })}`}
      </p>
      <div className={desktop ? "flex flex-wrap gap-3" : "grid grid-cols-2 gap-2"}>
        <Button
          ref={keepButton}
          variant="outline"
          className={desktop ? undefined : "h-11 rounded-lg border-line text-[15px]"}
          disabled={removal === "removing"}
          onClick={keep}
        >
          {t("bookDetail.keep")}
        </Button>
        <Button
          variant="danger"
          className={
            desktop
              ? undefined
              : "h-11 rounded-lg bg-danger text-[15px] text-on-ink hover:bg-danger"
          }
          disabled={removal === "removing"}
          onClick={remove}
        >
          {t("bookDetail.confirmRemove")}
        </Button>
      </div>
    </div>
  );

  if (asking && desktop) return confirm;

  // On a phone each fills the width, Remove under Mark as finished.
  const phoneButton = desktop ? undefined : "h-12 w-full rounded-lg";
  return (
    <div
      className={cn(
        "flex border-t border-line",
        desktop ? "flex-wrap items-center gap-3 pt-6" : "flex-col gap-2.5 pt-5",
      )}
    >
      {onMarkFinished === null ? null : (
        <Button variant="outline" className={phoneButton} onClick={onMarkFinished}>
          {t("bookDetail.markFinished")}
        </Button>
      )}
      {asking ? (
        confirm
      ) : (
        <Button
          ref={removeButton}
          variant="danger-text"
          className={phoneButton}
          onClick={() => setRemoval("confirming")}
        >
          {t("bookDetail.remove")}
        </Button>
      )}
    </div>
  );
}
