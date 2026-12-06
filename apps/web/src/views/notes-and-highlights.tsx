import {
  highlightCount,
  type HighlightColour,
  type HighlightGroup,
  type PlacedHighlight,
} from "@margin/core";
import { buttonVariants, Chip, cn } from "@margin/ui";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { formatNumber, t, tPlural } from "../i18n/t";
import { useLibrary } from "../library-context";
import { AppShell, TITLE_HEADING } from "./app-shell";
import { exportableIn, ExportNotesButton } from "./export-notes";
import { LibraryLoadError } from "./library-load-error";
import { readerAtHighlight } from "./reader";
import { Underline } from "./underline";

/** The Highlights, as far as they have loaded. */
type NotesLoad =
  | { status: "loading" }
  | { status: "failed"; retrying: boolean }
  | { status: "loaded"; groups: HighlightGroup[] };

/** The search parameter naming the Book whose chip is chosen. */
const BOOK_PARAM = "book";

/** Notes & highlights with one Book's chip chosen. */
export function notesOfBook(bookId: string): string {
  return `/notes?${new URLSearchParams({ [BOOK_PARAM]: bookId }).toString()}`;
}

/** `/notes?book=`: DesktopNotes, every Highlight grouped by Book, or DesktopStateNotesEmpty. */
export function NotesAndHighlightsView() {
  const { library } = useLibrary();
  const [load, setLoad] = useState<NotesLoad>({ status: "loading" });
  // Each attempt to read the Highlights; trying again starts a new one.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    library
      .highlightsByBook()
      .then((groups) => {
        if (!cancelled) setLoad({ status: "loaded", groups });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        reportError(error);
        // A list already shown stays; one never read says it failed.
        setLoad((current) =>
          current.status === "loaded" ? current : { status: "failed", retrying: false },
        );
      });
    return () => {
      cancelled = true;
    };
  }, [library, attempt]);

  // Read them again when Sync brings a Highlight or Note from another Device.
  useEffect(
    () =>
      library.onSyncedChanges((changes) => {
        const highlightsChanged = changes.some(
          ({ kind }) => kind === "highlight" || kind === "book-id-changed",
        );
        if (highlightsChanged) setAttempt((count) => count + 1);
      }),
    [library],
  );

  const retry = useCallback(() => {
    setLoad({ status: "failed", retrying: true });
    setAttempt((count) => count + 1);
  }, []);

  return (
    <AppShell>
      <NotesContent load={load} retry={retry} />
    </AppShell>
  );
}

function NotesContent({ load, retry }: { load: NotesLoad; retry: () => void }) {
  switch (load.status) {
    case "loading":
      return (
        <>
          <NotesHeader />
          <p role="status" className="sr-only">
            {t("notes.loading")}
          </p>
        </>
      );
    case "failed":
      return (
        <>
          <NotesHeader />
          <LibraryLoadError failure={{ retrying: load.retrying, retry }} level={2} />
        </>
      );
    case "loaded":
      return load.groups.length === 0 ? <EmptyNotes /> : <LoadedNotes groups={load.groups} />;
    default: {
      const _exhaustive: never = load;
      return _exhaustive;
    }
  }
}

/** The title, over the hand-lettered summary once there is one, beside its action. */
function NotesHeader({ summary, action }: { summary?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
      <div className="flex flex-col">
        <h1 className={TITLE_HEADING}>{t("notes.title")}</h1>
        {summary === undefined ? null : (
          <>
            <p className="m-0 mt-2.5 font-hand text-2xl leading-[1.1] text-orange-ink">{summary}</p>
            <Underline width={130} />
          </>
        )}
      </div>
      {action}
    </header>
  );
}

function LoadedNotes({ groups }: { groups: HighlightGroup[] }) {
  const [searchParams, setSearchParams] = useSearchParams();
  // A Book no longer listed (or never) leaves every Book shown.
  const chosen = groups.find(({ book }) => book.id === searchParams.get(BOOK_PARAM)) ?? null;
  const total = useMemo(() => highlightCount(groups), [groups]);
  const shown = chosen ? [chosen] : groups;

  const choose = (bookId: string | null) => {
    setSearchParams(bookId === null ? {} : { [BOOK_PARAM]: bookId }, { replace: true });
  };

  return (
    <>
      <NotesHeader
        summary={t("notes.summary", {
          highlights: tPlural({ key: "notes.highlights", count: total }, { count: total }),
          books: tPlural({ key: "notes.books", count: groups.length }, { count: groups.length }),
        })}
        action={
          // Exports what the chosen chip shows.
          <ExportNotesButton
            scope={chosen ? { kind: "book", bookId: chosen.book.id } : { kind: "all" }}
            label={t("export.asMarkdown")}
            exportable={exportableIn(shown)}
          />
        }
      />
      <div role="group" aria-label={t("notes.filters")} className="flex flex-wrap gap-2">
        <FilterChip
          label={t("notes.filter.all")}
          count={total}
          selected={chosen === null}
          onClick={() => choose(null)}
        />
        {groups.map(({ book, highlights }) => (
          <FilterChip
            key={book.id}
            label={book.title}
            count={highlights.length}
            selected={chosen?.book.id === book.id}
            onClick={() => choose(book.id)}
          />
        ))}
      </div>
      {shown.map((group) => (
        <BookHighlights key={group.book.id} group={group} />
      ))}
    </>
  );
}

function FilterChip({
  label,
  count,
  selected,
  onClick,
}: {
  label: string;
  count: number;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <Chip selected={selected} onClick={onClick} className="max-w-full">
      <span className="truncate">{label}</span>{" "}
      <span
        className={cn(
          "text-[13px] font-medium tabular-nums",
          selected ? "text-on-ink-2" : "text-ink-2",
        )}
      >
        {formatNumber(count)}
      </span>
    </Chip>
  );
}

/** One Book's Highlights under its title, in the order of its text. */
function BookHighlights({ group }: { group: HighlightGroup }) {
  const { book, removed, highlights } = group;
  const headingId = `notes-book-${book.id}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-0.5">
        <h2
          id={headingId}
          className="m-0 font-display text-[clamp(24px,3vw,30px)] leading-[1.1] font-extrabold tracking-[-0.02em]"
        >
          {book.title}
        </h2>
        {book.author === null ? null : <p className="m-0 text-[15px] text-ink-2">{book.author}</p>}
      </div>
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,360px),1fr))] items-start gap-5 p-0">
        {highlights.map((highlight) => (
          <li key={highlight.id} className="flex">
            <HighlightCard bookId={book.id} removed={removed} highlight={highlight} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** How a Highlight's colour shows on a card: its swatch and its fill on the page. */
export const COLOUR_LOOK: Record<HighlightColour, { swatch: string; tint: string }> = {
  YELLOW: { swatch: "bg-sw-butter", tint: "bg-hl-butter" },
  GREEN: { swatch: "bg-sw-sage", tint: "bg-hl-sage" },
  PINK: { swatch: "bg-sw-blush", tint: "bg-hl-blush" },
};

/** One Highlight: its colour and place, its text, its Note, and Open in book unless the Book was Removed. */
export function HighlightCard({
  bookId,
  removed,
  highlight,
}: {
  bookId: string;
  removed: boolean;
  highlight: PlacedHighlight;
}) {
  const { id, colour, place, text, note } = highlight;
  const quoteId = `highlight-${id}`;
  return (
    <article className="flex w-full flex-col gap-3 rounded-[18px] border border-line bg-card px-[22px] pt-[22px] pb-1.5">
      <p className="m-0 flex items-center gap-[9px] text-sm text-ink-2">
        <span
          aria-hidden="true"
          className={cn("h-1.5 w-[18px] -rotate-8 rounded-[3px]", COLOUR_LOOK[colour].swatch)}
        />
        <span>
          {t(`notes.colour.${colour}`)}
          {place === null ? null : ` · ${placeLabel(place)}`}
        </span>
      </p>
      <blockquote
        id={quoteId}
        className="m-0 font-display text-[19px] leading-[1.55] whitespace-pre-line"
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
      {note === null ? null : (
        <div className="flex flex-col gap-px">
          <span className="text-[13px] font-semibold text-ink-2">{t("notes.yourNote")}</span>
          <p className="m-0 -rotate-[0.6deg] font-hand text-[23px] leading-[1.2] whitespace-pre-line text-orange-ink">
            {note}
          </p>
        </div>
      )}
      <div className="mt-auto flex min-h-11 items-center justify-end gap-2 border-t border-line-soft">
        {removed ? (
          <p className="m-0 flex flex-col py-2 text-sm text-ink-2">
            <span className="text-[15px] font-bold text-ink">{t("notes.notOnDevice")}</span>
            {t("notes.importAgain")}
          </p>
        ) : (
          <Link
            to={readerAtHighlight({ bookId, highlightId: id })}
            aria-describedby={quoteId}
            className="flex min-h-11 items-center text-[15px] font-bold text-orange-ink no-underline hover:text-ink hover:underline"
          >
            {t("notes.openInBook")}
          </Link>
        )}
      </div>
    </article>
  );
}

/** "Chapter 2, page 8", or "Page 3" before the first chapter. */
export function placeLabel({ page, chapter }: NonNullable<PlacedHighlight["place"]>): string {
  return chapter === null ? t("notes.page", { page }) : t("notes.chapterPage", { chapter, page });
}

const STEPS = ["notes.empty.step1", "notes.empty.step2", "notes.empty.step3"] as const;
const SAMPLE_FILLS = ["bg-hl-butter", "bg-hl-sage", "bg-hl-blush"] as const;

/** DesktopStateNotesEmpty: a sentence waiting for a colour, the three steps to a first Highlight. */
function EmptyNotes() {
  return (
    <>
      <NotesHeader
        summary={t("notes.empty.subtitle")}
        action={
          <ExportNotesButton
            scope={{ kind: "all" }}
            label={t("export.asMarkdown")}
            exportable="none"
            className="max-w-[300px]"
          />
        }
      />
      <div className="flex flex-wrap items-start gap-x-14 gap-y-10">
        <div
          aria-hidden="true"
          className="flex min-w-0 flex-[1_1_420px] flex-col gap-[18px] rounded-[18px] border border-line bg-card px-[clamp(20px,3vw,32px)] pt-8 pb-7"
        >
          <span className="text-sm font-semibold text-ink-2">{t("notes.empty.sampleSource")}</span>
          <p className="m-0 font-display text-[clamp(19px,2.2vw,22px)] leading-[1.55]">
            It is a truth universally acknowledged,{" "}
            <span className="rounded-[3px] outline-2 outline-offset-3 outline-orange outline-dashed">
              that a single man in possession of a good fortune
            </span>
            , must be in want of a wife.
          </p>
          <div className="flex items-center gap-3">
            {SAMPLE_FILLS.map((fill) => (
              <span key={fill} className={cn("size-[30px] rounded-full", fill)} />
            ))}
            <span className="ml-1.5 font-hand text-[23px] text-orange-ink">
              {t("notes.empty.pickOne")}
            </span>
          </div>
        </div>
        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-5">
          <h2 className="m-0 font-display text-[clamp(26px,3vw,32px)] leading-[1.1] font-extrabold tracking-[-0.02em]">
            {t("notes.empty.title")}
          </h2>
          <ol className="m-0 flex list-none flex-col gap-3.5 p-0 text-[17px] leading-[1.45]">
            {STEPS.map((step, index) => (
              <li key={step} className="flex gap-3.5">
                <span
                  aria-hidden="true"
                  className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-ink text-sm font-bold text-on-ink"
                >
                  {formatNumber(index + 1)}
                </span>
                {t(step)}
              </li>
            ))}
          </ol>
          <Link
            to="/library"
            className={cn(
              buttonVariants({ size: "hand" }),
              "mt-2 self-start rounded-lg no-underline",
            )}
          >
            {t("notes.empty.openBook")}
          </Link>
        </div>
      </div>
    </>
  );
}
