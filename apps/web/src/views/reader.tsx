import {
  isOnScreen,
  type BookStatus,
  type Bookmark,
  type ReadingBook,
  type ScreenPlace,
  type ScreenRange,
} from "@margin/core";
import { showBook, WIDE_MIN_WIDTH, type BookStyle, type BookView } from "@margin/epub";
import { Button, cn, IndeterminateBar } from "@margin/ui";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type PointerEvent,
  type MouseEvent,
} from "react";
import { Link, useParams } from "react-router";
import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import { bookStyleOf, readerThemeProps, usePrefersReducedMotion } from "../reading-style";
import { useMediaQuery } from "../use-media-query";
import { BookError, type BookProblem } from "./book-error";
import { ContentsSheet } from "./contents-sheet";
import { Cover } from "./cover";
import { TextAndThemeSheet } from "./text-and-theme-sheet";

type ReaderState =
  | { kind: "opening" }
  | { kind: "opened"; reading: ReadingBook }
  | { kind: "failed"; problem: BookProblem };

/** `/read/:id`: opens the Book, then shows it, or the book-error state. */
export function ReaderView() {
  const { id = "" } = useParams();
  // Keyed, so opening another Book starts from a fresh state.
  return <OpenBook key={id} id={id} />;
}

function OpenBook({ id }: { id: string }) {
  const { library, readingSettings } = useLibrary();
  const [state, setState] = useState<ReaderState>({ kind: "opening" });

  useEffect(() => {
    let cancelled = false;
    library
      .open(id)
      .then((outcome) => {
        if (cancelled) return;
        setState(
          outcome.status === "opened"
            ? { kind: "opened", reading: outcome.reading }
            : { kind: "failed", problem: outcome },
        );
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "failed", problem: { reason: "unreadable" } });
      });
    return () => {
      cancelled = true;
    };
  }, [library, id]);

  const onDamaged = useCallback(
    () =>
      setState((current) =>
        current.kind === "opened"
          ? { kind: "failed", problem: { reason: "damaged", book: current.reading.book } }
          : current,
      ),
    [],
  );

  switch (state.kind) {
    case "opening":
      return (
        <div {...readerThemeProps(readingSettings.theme)} className="min-h-dvh bg-reader-backdrop">
          <p role="status" className="sr-only">
            {t("reader.opening")}
          </p>
        </div>
      );
    case "failed":
      return <BookError problem={state.problem} />;
    case "opened":
      return <Reader reading={state.reading} onDamaged={onDamaged} />;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

const CHROME_BUTTON =
  "flex size-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-hover";
// The focus ring sits inside the zone: the page frame's edges would clip one outside it.
const TURN_ZONE = "cursor-default bg-transparent focus-visible:-outline-offset-4";
// WIDE_MIN_WIDTH in @margin/epub counts 160 px for these two buttons, the
// gaps beside them and the reader area's padding (2 × 52 + 2 × 12 + 2 × 16).
const TURN_BUTTON =
  "flex size-[52px] shrink-0 items-center self-center justify-center rounded-full border-[1.5px] border-line bg-reader-chrome text-ink transition-transform duration-(--motion-press) hover:bg-hover active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100";

/** Shortest horizontal drag that counts as a swipe (px). */
const SWIPE_MIN_DISTANCE = 40;

/**
 * The sheet open with the Book, if any. On wide windows (WIDE_MIN_WIDTH in
 * @margin/epub) Contents is a side panel and Text & theme a popover under Aa.
 */
type OpenSheet = "contents" | "text-and-theme" | null;

const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });

/** DesktopReader: the Book in Screens, with its chrome and footer. */
function Reader({ reading, onDamaged }: { reading: ReadingBook; onDamaged: () => void }) {
  const { library, readingSettings, changeReadingSettings } = useLibrary();
  const reducedMotion = usePrefersReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<BookView | null>(null);
  // How the text should look now; the Book is shown with it, then kept in step.
  const style = useRef<BookStyle | null>(null);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  // Null until the first Screen is laid out.
  const [place, setPlace] = useState<ScreenPlace | null>(null);
  const [screen, setScreen] = useState<(ScreenRange & { text: string }) | null>(null);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [atEnd, setAtEnd] = useState(false);
  const [status, setStatus] = useState<BookStatus>(reading.book.status);
  // Counts Screens shown, so every Page turn is announced, even one that stays on the same Page.
  const [screens, setScreens] = useState(0);
  const [chromeShown, setChromeShown] = useState(true);
  const wide = useMediaQuery(`(min-width: ${WIDE_MIN_WIDTH}px)`);

  // Before showing the Book below, so it opens with the Reading settings.
  useEffect(() => {
    if (!root.current) return;
    style.current = bookStyleOf({ settings: readingSettings, themed: root.current, reducedMotion });
    void view.current?.setStyle(style.current).catch(() => {});
  }, [readingSettings, reducedMotion]);

  useEffect(() => {
    const container = host.current;
    const initialStyle = style.current;
    if (!container || !initialStyle) return;
    let cancelled = false;
    let shown: BookView | null = null;
    const bookId = reading.book.id;
    showBook({
      file: reading.file,
      container,
      position: reading.position,
      style: initialStyle,
      onRelocate: ({ cfi, end, text, cause, atEnd: lastScreen }) => {
        if (cancelled) return;
        setPlace(reading.locate(cfi));
        setScreen({ start: cfi, end, text });
        setAtEnd(lastScreen);
        setScreens((count) => count + 1);
        // A Page turn means the Book is being read (Book status rules in CONTEXT.md).
        if (cause === "page-turn") setStatus("READING");
        // Not waited for: the library applies its writes in order before any later read.
        void library.recordPosition({ bookId, cfi, cause }).catch(() => {});
      },
    })
      .then((bookView) => {
        if (cancelled) return bookView.destroy();
        shown = bookView;
        view.current = bookView;
        // Reading settings changed while the Book was being laid out.
        if (style.current && style.current !== initialStyle) {
          void bookView.setStyle(style.current).catch(() => {});
        }
      })
      .catch(() => {
        if (!cancelled) onDamaged();
      });
    return () => {
      cancelled = true;
      shown?.destroy();
      view.current = null;
    };
  }, [library, reading, onDamaged]);

  useEffect(() => {
    let cancelled = false;
    library
      .bookmarks(reading.book.id)
      .then((saved) => {
        if (!cancelled) setBookmarks(saved);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [library, reading]);

  const next = useCallback(() => void view.current?.next(), []);
  const prev = useCallback(() => void view.current?.prev(), []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      // Arrow keys inside a control (the sheet's radio groups) belong to it.
      if (event.target instanceof Element && event.target.closest("input, select, textarea"))
        return;
      if (event.key === "ArrowRight" || event.key === "PageDown") next();
      else if (event.key === "ArrowLeft" || event.key === "PageUp") prev();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [next, prev]);

  const swipe = useSwipe({ onForward: next, onBack: prev });

  // The Bookmarks on the Screen showing now: the toggle removes these, or adds one.
  const onScreen = screen ? bookmarks.filter(({ cfi }) => isOnScreen({ cfi, screen })) : [];
  const bookmarking = useRef(false);
  const toggleBookmark = async () => {
    if (!screen || bookmarking.current) return;
    bookmarking.current = true;
    const bookId = reading.book.id;
    try {
      if (onScreen.length > 0) {
        await Promise.all(onScreen.map(({ id }) => library.removeBookmark(id)));
      } else {
        await library.addBookmark({ bookId, cfi: screen.start, text: screen.text });
      }
      setBookmarks(await library.bookmarks(bookId));
    } catch {
      // Unchanged: the toggle keeps showing what is saved.
    } finally {
      bookmarking.current = false;
    }
  };

  const goTo = (cfi: string) => {
    setSheet(null);
    void view.current?.goTo(cfi).catch(() => {});
  };

  const toggleSheet = (which: Exclude<OpenSheet, null>) =>
    setSheet((open) => (open === which ? null : which));

  const closeSheet = useCallback(() => setSheet(null), []);

  const textAndThemeSheet = (placement: ComponentProps<typeof TextAndThemeSheet>["placement"]) => (
    <TextAndThemeSheet
      id="text-and-theme"
      placement={placement}
      settings={readingSettings}
      onChange={changeReadingSettings}
      reducedMotion={reducedMotion}
      onClose={closeSheet}
    />
  );

  const toggleChrome = () => {
    // The popover hangs from the top bar: hiding the bar closes it, rather
    // than leave it open unseen.
    if (chromeShown && wide && sheet === "text-and-theme") setSheet(null);
    setChromeShown(!chromeShown);
  };

  const markFinished = () => {
    void library
      .markFinished(reading.book.id)
      .then(() => setStatus("FINISHED"))
      .catch(() => {});
  };

  return (
    <div
      ref={root}
      {...readerThemeProps(readingSettings.theme)}
      className="relative flex h-dvh flex-col overflow-hidden bg-reader-backdrop text-ink"
    >
      {/*
        The top bar and footer keep fixed heights: a band that grew or shrank
        as its text changed would lay the Book out again on a Page turn.
      */}
      <header
        hidden={!chromeShown}
        id="reader-top-bar"
        className="flex h-16 shrink-0 items-center gap-2 border-b border-line bg-reader-chrome px-[clamp(8px,2vw,16px)]"
      >
        <Link
          to="/library"
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-full pr-3.5 pl-2 text-[15px] font-semibold text-ink no-underline hover:bg-hover max-[479px]:pr-2"
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 5l-7 7 7 7" />
          </svg>
          {/* Icon only on a phone, still named Library. */}
          <span className="max-[479px]:sr-only">{t("reader.library")}</span>
        </Link>
        <div className="flex min-w-0 flex-1 items-baseline justify-center gap-x-2.5 overflow-hidden whitespace-nowrap max-[599px]:flex-col max-[599px]:items-center">
          <p className="m-0 max-w-full min-w-0 truncate font-display text-lg leading-6 font-extrabold tracking-[-0.01em]">
            {reading.book.title}
          </p>
          {reading.book.author ? (
            <p className="m-0 max-w-full min-w-0 truncate text-sm leading-5 text-ink-2">
              {reading.book.author}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          aria-label={t("reader.contents")}
          aria-expanded={sheet === "contents"}
          aria-controls="contents"
          className={CHROME_BUTTON}
          onClick={() => toggleSheet("contents")}
        >
          <svg
            aria-hidden="true"
            width="21"
            height="21"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M9 6h11M9 12h11M9 18h11" />
            <path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" strokeWidth="2.8" />
          </svg>
        </button>
        <button
          type="button"
          aria-label={t("reader.bookmark")}
          aria-pressed={onScreen.length > 0}
          disabled={!screen}
          className={cn(CHROME_BUTTON, "disabled:opacity-50")}
          onClick={() => void toggleBookmark()}
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill={onScreen.length > 0 ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          >
            <path d="M6 4h12v17l-6-4-6 4z" />
          </svg>
        </button>
        {/* The popover hangs from this wrapper, under Aa. */}
        <div className="relative shrink-0">
          <button
            type="button"
            aria-label={t("reader.textAndTheme")}
            aria-expanded={sheet === "text-and-theme"}
            aria-controls="text-and-theme"
            className={cn(CHROME_BUTTON, "font-display text-lg font-extrabold")}
            onClick={() => toggleSheet("text-and-theme")}
          >
            <span aria-hidden="true">Aa</span>
          </button>
          {wide && sheet === "text-and-theme" ? textAndThemeSheet("popover") : null}
        </div>
      </header>

      {/*
        The Contents side panel and the page frame share this row, so the frame
        narrows while the panel is open and the Book lays out again, keeping
        the Reading position. Below the wide layout Contents is a bottom sheet.
      */}
      <div className="flex min-h-0 flex-1">
        {sheet === "contents" ? (
          <ContentsSheet
            id="contents"
            placement={wide ? "side" : "bottom"}
            chapters={reading.chapters}
            currentChapter={place?.chapter?.number ?? null}
            bookmarks={bookmarks}
            onGoTo={goTo}
            onClose={closeSheet}
          />
        ) : null}
        <main
          aria-label={reading.book.title}
          className={cn(
            "flex min-w-0 flex-1 items-stretch justify-center",
            wide && "gap-3 px-4 py-8",
          )}
        >
          {wide ? <TurnButton direction="previous" onClick={prev} /> : null}
          {/* The page frame: the Book on the page colour, framed on the backdrop when wide. */}
          <div
            className={cn(
              "relative min-w-0 flex-1 bg-reader-page",
              wide && "max-w-[1080px] rounded-sm shadow-reader-page",
            )}
          >
            <div ref={host} className="absolute inset-0" />
            {/* Turn zones: left third back, right third forward, centre shows or hides the chrome. */}
            <div
              className="absolute inset-0 grid touch-pinch-zoom grid-cols-3 select-none"
              onPointerDown={swipe.onPointerDown}
              onPointerUp={swipe.onPointerUp}
              onClickCapture={swipe.onClickCapture}
            >
              <TurnZone label={t("reader.previous")} besideButton={wide} onClick={prev} />
              <button
                type="button"
                aria-label={t(chromeShown ? "reader.hideControls" : "reader.showControls")}
                aria-expanded={chromeShown}
                aria-controls="reader-top-bar reader-footer"
                className={TURN_ZONE}
                onClick={toggleChrome}
              />
              <TurnZone label={t("reader.next")} besideButton={wide} onClick={next} />
            </div>
            {atEnd ? (
              <LastScreen finished={status === "FINISHED"} onMarkFinished={markFinished} />
            ) : null}
            {place ? null : <LayingOut reading={reading} />}
          </div>
          {wide ? <TurnButton direction="next" onClick={next} /> : null}
        </main>
      </div>
      {/* Outside the top bar, so hiding the chrome leaves the bottom sheet up. */}
      {!wide && sheet === "text-and-theme" ? textAndThemeSheet("bottom") : null}

      <footer
        hidden={!chromeShown}
        id="reader-footer"
        className="flex h-14 shrink-0 flex-wrap content-center items-center gap-x-6 gap-y-1 border-t border-line bg-reader-chrome px-[clamp(16px,3vw,24px)] text-sm leading-5 text-ink-2 tabular-nums max-[479px]:h-[60px] max-[479px]:gap-x-4"
      >
        {place ? (
          <>
            <span className="max-[479px]:basis-full">
              {t("reader.page", { page: place.page, pageCount: place.pageCount })}
            </span>
            {place.chapter ? (
              <span>
                {t("reader.chapterPage", {
                  page: place.chapter.page,
                  pageCount: place.chapter.pageCount,
                })}
              </span>
            ) : null}
            <span>{t("reader.percentOfBook", { percent: percent.format(place.fraction) })}</span>
          </>
        ) : null}
      </footer>
      <p role="status" className="sr-only">
        {place ? t("reader.page", { page: place.page, pageCount: place.pageCount }) : ""}
        {/* A changed text node makes screen readers announce the same words again. */}
        {screens % 2 === 0 ? "" : "\u00a0"}
      </p>
    </div>
  );
}

/**
 * A side third of the page frame that turns the Screen when tapped. Beside a round
 * turn button (wide layout) it stays a pointer target only, so keyboards and
 * screen readers meet one Previous and one Next, not two of each.
 */
function TurnZone({
  label,
  besideButton,
  onClick,
}: {
  label: string;
  besideButton: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-hidden={besideButton || undefined}
      tabIndex={besideButton ? -1 : undefined}
      className={TURN_ZONE}
      onClick={onClick}
    />
  );
}

/** A round Previous or Next button beside the page frame (wide layout), in the app document (ADR-0003). */
function TurnButton({
  direction,
  onClick,
}: {
  direction: "previous" | "next";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={t(direction === "previous" ? "reader.previous" : "reader.next")}
      className={TURN_BUTTON}
      onClick={onClick}
    >
      <svg
        aria-hidden="true"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={direction === "previous" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
      </svg>
    </button>
  );
}

/** The opening state: the cover and where the Book opens, while its pages are laid out. */
function LayingOut({ reading }: { reading: ReadingBook }) {
  const { chapter, page } = reading.opening;
  return (
    <div className="absolute inset-0 z-[5] flex flex-col items-center justify-center gap-5 bg-reader-page px-6 text-center">
      <div className="w-[clamp(96px,22vw,150px)]">
        <Cover book={reading.book} />
      </div>
      <p className="m-0 font-display text-lg font-semibold tabular-nums">
        {chapter === null
          ? t("reader.openingPage", { page })
          : t("reader.openingChapterPage", { chapter, page })}
      </p>
      <IndeterminateBar labelledBy="laying-out" className="w-[min(220px,60vw)]" />
      <p id="laying-out" className="m-0 text-sm text-ink-2">
        {t("reader.layingOut")}
      </p>
    </div>
  );
}

/** On the Book's last Screen: Mark as finished, or Finished once it is. */
function LastScreen({
  finished,
  onMarkFinished,
}: {
  finished: boolean;
  onMarkFinished: () => void;
}) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute inset-x-0 bottom-3 z-[5] flex justify-center"
    >
      {finished ? (
        <p className="m-0 rounded-chip bg-reader-accent px-4 py-2 text-sm font-bold text-reader-on-accent">
          {t("reader.finished")}
        </p>
      ) : (
        <Button className="pointer-events-auto" onClick={onMarkFinished}>
          {t("reader.markFinished")}
        </Button>
      )}
    </div>
  );
}

/**
 * A horizontal drag over the turn zones turns the Screen (right to left goes
 * forward) and swallows the click that would otherwise follow it.
 */
function useSwipe({ onForward, onBack }: { onForward: () => void; onBack: () => void }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);

  return {
    onPointerDown: (event: PointerEvent) => {
      start.current = { x: event.clientX, y: event.clientY };
      swiped.current = false;
    },
    onPointerUp: (event: PointerEvent) => {
      const from = start.current;
      start.current = null;
      if (!from) return;
      const dx = event.clientX - from.x;
      const dy = event.clientY - from.y;
      if (Math.abs(dx) < SWIPE_MIN_DISTANCE || Math.abs(dx) <= Math.abs(dy)) return;
      swiped.current = true;
      if (dx < 0) onForward();
      else onBack();
    },
    onClickCapture: (event: MouseEvent) => {
      if (!swiped.current) return;
      swiped.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
