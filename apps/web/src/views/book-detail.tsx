import type { Book, BookDetail, BookStatus, OpenAt } from "@margin/core";
import { Button, buttonVariants, cn } from "@margin/ui";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import type { MessageKey } from "../i18n/en";
import { formatNumber, t, tPlural } from "../i18n/t";
import { useLibrary } from "../library-context";
import { removedBookState } from "../removed-book";
import { AppShell } from "./app-shell";
import { Cover } from "./cover";
import { finishedScreen } from "./finished";
import { LibraryLoadError } from "./library-load-error";
import { HighlightCard, notesOfBook } from "./notes-and-highlights";
import { readerAt } from "./reader";
import { BookProgress, FavoriteButton } from "./shelf";

/** The Book detail, as far as it has loaded; `missing` when the Book is Removed or unknown. */
type DetailLoad =
  | { status: "loading" }
  | { status: "failed"; retrying: boolean }
  | { status: "missing" }
  | { status: "loaded"; detail: BookDetail };

/** `/book/:id`: DesktopBookDetail. A Removed or unknown Book goes back to the library. */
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
      return (
        <AppShell>
          <BookDetailPage detail={load.detail} onChange={refresh} />
        </AppShell>
      );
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

/** `onChange` reads the Book detail again after the page changed the Book. */
function BookDetailPage({ detail, onChange }: { detail: BookDetail; onChange: () => void }) {
  const { library } = useLibrary();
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
    <>
      <BookBand book={book} onFavorite={setFavorite} />
      <BookCounts
        chapterCount={chapters.length}
        pageCount={book.pageCount}
        highlightCount={highlightCount}
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))] items-start gap-x-12 gap-y-10">
        <section aria-labelledby="your-highlights" className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="your-highlights" className={SECTION_HEADING}>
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
          ) : (
            <ul className="m-0 flex list-none flex-col gap-4 p-0">
              {latestHighlights.map((highlight) => (
                <li key={highlight.id} className="flex">
                  <HighlightCard bookId={book.id} removed={false} highlight={highlight} />
                </li>
              ))}
            </ul>
          )}
        </section>
        <BookContents bookId={book.id} chapters={chapters} />
      </div>
      <BookActions
        book={book}
        highlightCount={highlightCount}
        onMarkFinished={book.status === "FINISHED" ? null : markFinished}
      />
    </>
  );
}

/**
 * The forest band: the cover with its heart, title, author, where the reader
 * is, progress and the hand-lettered main button.
 */
function BookBand({ book, onFavorite }: { book: Book; onFavorite: (favorite: boolean) => void }) {
  const page = book.progress?.page ?? 1;
  const chapter = book.progress?.chapter ?? null;
  const main = MAIN_ACTION[book.status];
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
        <p className="m-0 mt-4 text-[15px] leading-5 text-on-forest-2 tabular-nums">
          {chapter === null
            ? t("library.continue.page", { page, pageCount: book.pageCount })
            : t("library.continue.chapterPage", { chapter, page, pageCount: book.pageCount })}
        </p>
        <BookProgress book={book} tone="forest" className="max-w-[440px]" />
        <Link
          to={readerAt({ bookId: book.id, at: main.at })}
          className={cn(
            buttonVariants({ variant: "cream", size: "hand" }),
            "mt-5 self-start no-underline",
          )}
        >
          {t(main.label)}
        </Link>
      </div>
    </section>
  );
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
  const counts = [
    { key: "bookDetail.chapters", count: chapterCount },
    { key: "bookDetail.pages", count: pageCount },
    { key: "bookDetail.highlights", count: highlightCount },
  ] as const;
  return (
    <ul
      aria-label={t("bookDetail.counts")}
      className="m-0 grid list-none grid-cols-3 gap-[clamp(8px,2vw,20px)] p-0"
    >
      {counts.map(({ key, count }) => (
        <li
          key={key}
          className="flex min-w-0 flex-col rounded-[18px] border border-line bg-card px-[clamp(12px,2vw,22px)] py-4"
        >
          <span className="font-display text-[clamp(26px,4vw,38px)] leading-none font-extrabold tabular-nums">
            {formatNumber(count)}
          </span>{" "}
          <span className="mt-1.5 text-sm text-ink-2">{tPlural({ key, count })}</span>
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
            <li key={`${index}-${chapter.start}`} className="border-b border-line-soft">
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
 * library, which asks inline before it removes.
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

  if (asking) {
    return (
      <div
        role="group"
        aria-labelledby={questionId}
        className="flex flex-col gap-4 rounded-[18px] border-[1.5px] border-danger bg-card px-[clamp(16px,2.4vw,24px)] py-5"
        onKeyDown={(event) => {
          if (event.key !== "Escape" || removal === "removing") return;
          event.preventDefault();
          keep();
        }}
      >
        <p id={questionId} className="m-0 text-[17px] leading-normal">
          <strong>{t("bookDetail.removeConfirm", { title: book.title })}</strong>
          {highlightCount === 0
            ? null
            : ` ${tPlural({ key: "bookDetail.removeKeeps", count: highlightCount }, { count: highlightCount })}`}
        </p>
        <div className="flex flex-wrap gap-3">
          <Button
            ref={keepButton}
            variant="outline"
            disabled={removal === "removing"}
            onClick={keep}
          >
            {t("bookDetail.keep")}
          </Button>
          <Button variant="danger" disabled={removal === "removing"} onClick={remove}>
            {t("bookDetail.confirmRemove")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line pt-6">
      {onMarkFinished === null ? null : (
        <Button variant="outline" onClick={onMarkFinished}>
          {t("bookDetail.markFinished")}
        </Button>
      )}
      <Button ref={removeButton} variant="danger-text" onClick={() => setRemoval("confirming")}>
        {t("bookDetail.remove")}
      </Button>
    </div>
  );
}
