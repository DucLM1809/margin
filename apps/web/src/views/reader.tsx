import type { ReadingBook, ScreenPlace } from "@margin/core";
import { showBook, type BookView } from "@margin/epub";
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
import { BookError, type BookErrorReason } from "./book-error";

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
  const { library } = useLibrary();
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
        if (!cancelled) setState({ kind: "failed", reason: "missing-file" });
      });
    return () => {
      cancelled = true;
    };
  }, [library, id]);

  const onDamaged = useCallback(() => setState({ kind: "failed", reason: "damaged" }), []);

  switch (state.kind) {
    case "opening":
      return (
        <div className="min-h-dvh bg-reader-paper">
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

/** Shortest horizontal drag that counts as a swipe (px). */
const SWIPE_MIN_DISTANCE = 40;

const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });

/** DesktopReader: the Book in Screens, with its chrome and footer. */
function Reader({ reading, onDamaged }: { reading: ReadingBook; onDamaged: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<BookView | null>(null);
  const [place, setPlace] = useState<ScreenPlace | null>(null);
  // Counts Screens shown, so every Page turn is announced, even one that stays on the same Page.
  const [screens, setScreens] = useState(0);
  const [chromeShown, setChromeShown] = useState(true);

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    let cancelled = false;
    let shown: BookView | null = null;
    showBook({
      file: reading.file,
      container,
      onRelocate: (cfi) => {
        if (cancelled) return;
        setPlace(reading.locate(cfi));
        setScreens((count) => count + 1);
      },
    })
      .then((bookView) => {
        if (cancelled) return bookView.destroy();
        shown = bookView;
        view.current = bookView;
      })
      .catch(() => {
        if (!cancelled) onDamaged();
      });
    return () => {
      cancelled = true;
      shown?.destroy();
      view.current = null;
    };
  }, [reading, onDamaged]);

  const next = useCallback(() => void view.current?.next(), []);
  const prev = useCallback(() => void view.current?.prev(), []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") next();
      else if (event.key === "ArrowLeft" || event.key === "PageUp") prev();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [next, prev]);

  const swipe = useSwipe({ onForward: next, onBack: prev });

  return (
    <div className="relative grid h-dvh grid-rows-[minmax(0,1fr)_auto] overflow-hidden bg-reader-paper text-ink">
      <header
        hidden={!chromeShown}
        id="reader-chrome"
        className="absolute inset-x-0 top-0 z-10 flex h-14 items-center gap-2 px-[clamp(8px,2vw,24px)]"
      >
        <Link
          to="/library"
          aria-label={t("reader.back")}
          className="flex size-11 items-center justify-center rounded-lg text-ink hover:bg-hover"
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
            strokeLinejoin="round"
          >
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </Link>
        <p className="m-0 min-w-0 flex-1 truncate text-center font-display text-[15px] font-semibold">
          {reading.book.title}
        </p>
        {/* Contents and Text & theme open their sheets in later tickets. */}
        <button
          type="button"
          aria-label={t("reader.contents")}
          aria-disabled="true"
          className="flex size-11 items-center justify-center rounded-lg text-ink hover:bg-hover"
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
          aria-label={t("reader.textAndTheme")}
          aria-disabled="true"
          className="flex size-11 items-center justify-center rounded-lg font-display text-lg font-semibold text-ink hover:bg-hover"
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
            className="cursor-default bg-transparent"
            onClick={prev}
          />
          <button
            type="button"
            aria-label={t(chromeShown ? "reader.hideControls" : "reader.showControls")}
            aria-expanded={chromeShown}
            aria-controls="reader-chrome"
            className="cursor-default bg-transparent"
            onClick={() => setChromeShown((shown) => !shown)}
          />
          <button
            type="button"
            aria-label={t("reader.next")}
            className="cursor-default bg-transparent"
            onClick={next}
          />
        </div>
      </main>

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
            <span>{t("reader.share", { percent: percent.format(place.fraction) })}</span>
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
