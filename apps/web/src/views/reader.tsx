import {
  isOnScreen,
  type BookStatus,
  type Bookmark,
  type ReadingBook,
  type ScreenPlace,
  type ScreenRange,
} from "@margin/core";
import { showBook, type BookStyle, type BookView } from "@margin/epub";
import { Button, cn, IndeterminateBar } from "@margin/ui";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type MouseEvent,
} from "react";
import { Link, useParams } from "react-router";
import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import { bookStyleOf, readerThemeProps, usePrefersReducedMotion } from "../reading-style";
import { BookError, type BookErrorReason } from "./book-error";
import { ContentsSheet } from "./contents-sheet";
import { Cover } from "./cover";
import { TextAndThemeSheet } from "./text-and-theme-sheet";

type ReaderState =
  | { kind: "opening" }
  | { kind: "opened"; reading: ReadingBook }
  | { kind: "failed"; reason: BookErrorReason };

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
            : { kind: "failed", reason: outcome.reason },
        );
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "failed", reason: "unreadable" });
      });
    return () => {
      cancelled = true;
    };
  }, [library, id]);

  const onDamaged = useCallback(() => setState({ kind: "failed", reason: "damaged" }), []);

  switch (state.kind) {
    case "opening":
      return (
        <div {...readerThemeProps(readingSettings.theme)} className="min-h-dvh bg-(--reader-bg)">
          <p role="status" className="sr-only">
            {t("reader.opening")}
          </p>
        </div>
      );
    case "failed":
      return <BookError reason={state.reason} />;
    case "opened":
      return <Reader reading={state.reading} onDamaged={onDamaged} />;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

const CHROME_BUTTON = "flex size-11 items-center justify-center rounded-lg text-ink hover:bg-hover";
// The focus ring sits inside the zone: the reader's edges would clip one outside it.
const TURN_ZONE = "cursor-default bg-transparent focus-visible:-outline-offset-4";

/** Shortest horizontal drag that counts as a swipe (px). */
const SWIPE_MIN_DISTANCE = 40;

/** The sheet open over the Book, if any. */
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
      className="relative grid h-dvh grid-rows-[minmax(0,1fr)_auto] overflow-hidden bg-(--reader-bg) text-ink"
    >
      <header
        hidden={!chromeShown}
        id="reader-chrome"
        className="absolute inset-x-0 top-0 z-10 flex h-14 items-center gap-2 px-[clamp(8px,2vw,24px)]"
      >
        <Link to="/library" aria-label={t("reader.back")} className={CHROME_BUTTON}>
          <svg
            aria-hidden="true"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </Link>
        <p className="m-0 min-w-0 flex-1 truncate text-center font-display text-[15px] font-semibold">
          {reading.book.title}
        </p>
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
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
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
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill={onScreen.length > 0 ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          >
            <path d="M6 3h12v18l-6-4.5L6 21z" />
          </svg>
        </button>
        <button
          type="button"
          aria-label={t("reader.textAndTheme")}
          aria-expanded={sheet === "text-and-theme"}
          aria-controls="text-and-theme"
          className={cn(CHROME_BUTTON, "font-display text-lg font-semibold")}
          onClick={() => toggleSheet("text-and-theme")}
        >
          <span aria-hidden="true">Aa</span>
        </button>
      </header>

      <main aria-label={reading.book.title} className="relative min-h-0">
        <div ref={host} className="absolute inset-0" />
        {/* Turn zones: left third back, right third forward, centre shows or hides the chrome. */}
        <div
          className="absolute inset-0 grid touch-pinch-zoom grid-cols-3 select-none"
          onPointerDown={swipe.onPointerDown}
          onPointerUp={swipe.onPointerUp}
          onClickCapture={swipe.onClickCapture}
        >
          <button
            type="button"
            aria-label={t("reader.previous")}
            className={TURN_ZONE}
            onClick={prev}
          />
          <button
            type="button"
            aria-label={t(chromeShown ? "reader.hideControls" : "reader.showControls")}
            aria-expanded={chromeShown}
            aria-controls="reader-chrome"
            className={TURN_ZONE}
            onClick={() => setChromeShown((shown) => !shown)}
          />
          <button
            type="button"
            aria-label={t("reader.next")}
            className={TURN_ZONE}
            onClick={next}
          />
        </div>
        {atEnd ? (
          <LastScreen finished={status === "FINISHED"} onMarkFinished={markFinished} />
        ) : null}
        {place ? null : <LayingOut reading={reading} />}
      </main>

      {sheet === "text-and-theme" ? (
        <TextAndThemeSheet
          id="text-and-theme"
          settings={readingSettings}
          onChange={changeReadingSettings}
          reducedMotion={reducedMotion}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "contents" ? (
        <ContentsSheet
          id="contents"
          chapters={reading.chapters}
          currentChapter={place?.chapter?.number ?? null}
          bookmarks={bookmarks}
          onGoTo={goTo}
          onClose={() => setSheet(null)}
        />
      ) : null}

      <footer className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-[clamp(16px,3vw,40px)] pb-3 text-[13px] text-ink-2 tabular-nums">
        {place ? (
          <>
            <span>{t("reader.page", { page: place.page, pageCount: place.pageCount })}</span>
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

/** The opening state: the cover and where the Book opens, while its pages are laid out. */
function LayingOut({ reading }: { reading: ReadingBook }) {
  const { chapter, page } = reading.opening;
  return (
    <div className="absolute inset-0 z-[5] flex flex-col items-center justify-center gap-5 bg-(--reader-bg) px-6 text-center">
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
        <p className="m-0 rounded-chip bg-forest px-4 py-2 text-sm font-bold text-on-forest">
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
