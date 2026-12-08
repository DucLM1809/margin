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
import { AppShell, TITLE_HEADING, useDesktopLayout } from "./app-shell";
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

/**
 * The title, over the hand-lettered summary once there is one, beside its
 * action. On a phone the action's hint, if any, takes its own row.
 */
function NotesHeader({
  summary,
  action,
  underline = true,
}: {
  summary?: ReactNode;
  action?: ReactNode;
  /** Whether a stroke underlines the summary (StateNotesEmpty has none). */
  underline?: boolean;
}) {
  const desktop = useDesktopLayout();
  return (
    <header
      className={
        desktop
          ? "flex flex-wrap items-end justify-between gap-x-8 gap-y-5"
          : "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1"
      }
    >
      <div className="flex min-w-0 flex-col">
        <h1 className={desktop ? TITLE_HEADING : cn(TITLE_HEADING, "text-[46px] leading-none")}>
          {t(desktop ? "notes.title" : "notes.title.phone")}
        </h1>
        {summary === undefined ? null : (
          <>
            <p
              className={cn(
                "m-0 font-hand leading-[1.1] text-orange-ink",
                desktop ? "mt-2.5 text-2xl" : "mt-2 text-[22px]",
              )}
            >
              {summary}
            </p>
            {underline ? <Underline width={desktop ? 130 : 210} /> : null}
          </>
        )}
      </div>
      {action}
    </header>
  );
}

/** Notes' Export: the outline button on a desktop window, a round-ended "Export" on a phone. */
function NotesExport({ scope, exportable }: Pick<ExportProps, "scope" | "exportable">) {
  const desktop = useDesktopLayout();
  return desktop ? (
    <ExportNotesButton
      scope={scope}
      label={t("export.asMarkdown")}
      exportable={exportable}
      className="max-w-[300px]"
    />
  ) : (
    // Its parts sit in the header's grid: the button beside the title, the hint across under them.
    <ExportNotesButton
      scope={scope}
      label={t("export.asMarkdown")}
      shortLabel={t("export.short")}
      exportable={exportable}
      className="contents"
      buttonClassName="mt-1 h-11 gap-1.5 rounded-full pr-4 pl-3 text-[15px]"
      hintClassName="col-span-2 justify-self-end text-[13px]"
    />
  );
}

type ExportProps = Parameters<typeof ExportNotesButton>[0];

function LoadedNotes({ groups }: { groups: HighlightGroup[] }) {
  const desktop = useDesktopLayout();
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
          <NotesExport
            scope={chosen ? { kind: "book", bookId: chosen.book.id } : { kind: "all" }}
            exportable={exportableIn(shown)}
          />
        }
      />
      <div
        role="group"
        aria-label={t("notes.filters")}
        className={cn(
          "flex gap-2",
          // One row on a phone, scrolling sideways past the gutters.
          desktop
            ? "flex-wrap"
            : "-mx-5 -my-1 scroll-px-5 overflow-x-auto px-5 py-1 [scrollbar-width:none]",
        )}
      >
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
    // Kept whole in the phone's sideways row.
    <Chip selected={selected} onClick={onClick} className="max-w-full shrink-0">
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

/**
 * One Book's Highlights under its title, in the order of its text. On a phone
 * the title is left to screen readers: each card names its Book instead.
 */
function BookHighlights({ group }: { group: HighlightGroup }) {
  const desktop = useDesktopLayout();
  const { book, removed, highlights } = group;
  const headingId = `notes-book-${book.id}`;
  return (
    <section
      aria-labelledby={headingId}
      className={cn("flex flex-col", desktop ? "gap-4" : "-mt-3")}
    >
      <div className={desktop ? "flex flex-col gap-0.5" : "sr-only"}>
        <h2
          id={headingId}
          className="m-0 font-display text-[clamp(24px,3vw,30px)] leading-[1.1] font-extrabold tracking-[-0.02em]"
        >
          {book.title}
        </h2>
        {book.author === null || !desktop ? null : (
          <p className="m-0 text-[15px] text-ink-2">{book.author}</p>
        )}
      </div>
      <ul
        className={cn(
          "m-0 list-none p-0",
          desktop
            ? "grid grid-cols-[repeat(auto-fill,minmax(min(100%,360px),1fr))] items-start gap-5"
            : "flex flex-col gap-5",
        )}
      >
        {highlights.map((highlight) => (
          <li key={highlight.id} className="flex">
            <HighlightCard
              bookId={book.id}
              removed={removed}
              highlight={highlight}
              bookTitle={desktop ? null : book.title}
            />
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

/**
 * One Highlight: its colour and place, its text, its Note, and Open in book
 * unless the Book was Removed; with `bookTitle`, its foot names its Book. On a
 * phone it is smaller and names its colour for screen readers only.
 */
export function HighlightCard({
  bookId,
  removed,
  highlight,
  bookTitle = null,
}: {
  bookId: string;
  removed: boolean;
  highlight: PlacedHighlight;
  bookTitle?: string | null;
}) {
  const { id, colour, place, text, note } = highlight;
  const quoteId = `highlight-${id}`;
  const phone = !useDesktopLayout();
  return (
    <article
      className={cn(
        "flex w-full flex-col gap-3 rounded-[18px] border border-line bg-card",
        phone ? "px-[18px] pt-[18px] pb-1" : "px-[22px] pt-[22px] pb-1.5",
      )}
    >
      <p
        className={cn(
          "m-0 flex items-center gap-[9px] text-ink-2",
          phone ? "text-[13px]" : "text-sm",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "-rotate-8 rounded-[3px]",
            phone ? "h-1.5 w-4" : "h-1.5 w-[18px]",
            COLOUR_LOOK[colour].swatch,
          )}
        />
        {phone && place !== null ? (
          <span>
            <span className="sr-only">{t(`notes.colour.${colour}`)} · </span>
            {placeLabel(place)}
          </span>
        ) : (
          <span>
            {t(`notes.colour.${colour}`)}
            {place === null ? null : ` · ${placeLabel(place)}`}
          </span>
        )}
      </p>
      <blockquote
        id={quoteId}
        className={cn(
          "m-0 font-display leading-[1.55] whitespace-pre-line",
          phone ? "text-lg" : "text-[19px]",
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
      {note === null ? null : (
        <div className="flex flex-col gap-px">
          <span className="text-[13px] font-semibold text-ink-2">{t("notes.yourNote")}</span>
          <p
            className={cn(
              "m-0 -rotate-[0.6deg] font-hand leading-[1.2] whitespace-pre-line text-orange-ink",
              phone ? "text-[21px]" : "text-[23px]",
            )}
          >
            {note}
          </p>
        </div>
      )}
      <div
        className={cn(
          "mt-auto flex min-h-11 items-center gap-x-2 border-t border-line-soft",
          phone ? "flex-wrap justify-between" : "justify-end",
        )}
      >
        {bookTitle === null ? null : (
          <span className="min-w-0 flex-1 truncate text-sm font-bold">{bookTitle}</span>
        )}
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

/**
 * DesktopStateNotesEmpty, or StateNotesEmpty on a phone: a sentence waiting
 * for a colour, how to make a first Highlight, and Open a book.
 */
function EmptyNotes() {
  const desktop = useDesktopLayout();
  const sample = (
    <div
      aria-hidden="true"
      className={cn(
        "flex min-w-0 flex-col rounded-[18px] border border-line bg-card",
        desktop
          ? "flex-[1_1_420px] gap-[18px] px-[clamp(20px,3vw,32px)] pt-8 pb-7"
          : "gap-3.5 px-5 py-[22px]",
      )}
    >
      <span className={cn("font-semibold text-ink-2", desktop ? "text-sm" : "text-[13px]")}>
        {t("notes.empty.sampleSource")}
      </span>
      <p
        className={cn(
          "m-0 font-display leading-[1.55]",
          desktop ? "text-[clamp(19px,2.2vw,22px)]" : "text-lg",
        )}
      >
        It is a truth universally acknowledged,{" "}
        <span className="rounded-[3px] outline-2 outline-offset-3 outline-orange outline-dashed">
          that a single man in possession of a good fortune
        </span>
        , must be in want of a wife.
      </p>
      <div className={cn("flex items-center", desktop ? "gap-3" : "gap-2.5")}>
        {SAMPLE_FILLS.map((fill) => (
          <span
            key={fill}
            className={cn("rounded-full", desktop ? "size-[30px]" : "size-[26px]", fill)}
          />
        ))}
        <span
          className={cn(
            "ml-1.5 font-hand text-orange-ink",
            desktop ? "text-[23px]" : "ml-1 text-xl",
          )}
        >
          {t("notes.empty.pickOne")}
        </span>
      </div>
    </div>
  );
  const heading = (
    <h2
      className={cn(
        "m-0 font-display leading-[1.1] font-extrabold",
        desktop ? "text-[clamp(26px,3vw,32px)] tracking-[-0.02em]" : "text-2xl tracking-[-0.015em]",
      )}
    >
      {t("notes.empty.title")}
    </h2>
  );
  const openBook = (
    <Link
      to="/library"
      className={cn(
        buttonVariants({ size: "hand" }),
        "rounded-lg no-underline",
        desktop ? "mt-2 self-start" : "w-full",
      )}
    >
      {t("notes.empty.openBook")}
    </Link>
  );
  return (
    <>
      <NotesHeader
        summary={t("notes.empty.subtitle")}
        action={<NotesExport scope={{ kind: "all" }} exportable="none" />}
        underline={desktop}
      />
      {desktop ? (
        <div className="flex flex-wrap items-start gap-x-14 gap-y-10">
          {sample}
          <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-5">
            {heading}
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
            {openBook}
          </div>
        </div>
      ) : (
        <>
          {sample}
          <div className="-mt-2.5 flex flex-col gap-2">
            {heading}
            <p className="m-0 text-base leading-normal text-ink-2">{t("notes.empty.howPhone")}</p>
          </div>
          {openBook}
        </>
      )}
    </>
  );
}
