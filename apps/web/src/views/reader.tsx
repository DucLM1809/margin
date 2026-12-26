import {
  isHighlightId,
  startOf,
  isOnScreen,
  type BookStatus,
  type Bookmark,
  type Highlight,
  type HighlightColour,
  type HighlightId,
  type BookLocation,
  type OpenAt,
  type ReadingBook,
  type ScreenPlace,
  type SearchHit,
  type TextRange,
} from "@margin/core";
import {
  MARGIN_NOTES_MIN_WIDTH,
  WIDE_MIN_WIDTH,
  type BookStyle,
  type HighlightHit,
  type Point,
} from "@margin/epub";
import { Button, cn, IndeterminateBar, Toast } from "@margin/ui";
import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { Link, useLocation, useMatch, useNavigate, useParams, useSearchParams } from "react-router";
import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import {
  bookStyleOf,
  HIGHLIGHT_LOOK,
  readerThemeProps,
  usePrefersReducedMotion,
} from "../reading-style";
import {
  chapterStart,
  isEngineProblem,
  pageInChapterStart,
  showReading,
  type ReadingView,
  type DrawnHighlight,
  type ShownScreen,
} from "../show-reading";
import { useElementWidth } from "../use-element-width";
import { useMediaQuery } from "../use-media-query";
import { useToast } from "../use-toast";
import { BookError, type BookProblem } from "./book-error";
import { BookSearch } from "./book-search";
import { useDesktopLayout } from "./app-shell";
import { ContentsSheet, PhoneContentsSheet } from "./contents-sheet";
import { finishedScreen } from "./finished";
import { LibraryLink } from "./library-link";
import {
  MarginColumn,
  MarginNote,
  NoteMarker,
  NoteSheet,
  PhoneNoteSheet,
  type MarginSide,
  type NoteActions,
  type OpenNote,
} from "./notes";
import { Cover } from "./cover";
import { aboutTarget, HighlightPopover, type PopoverTarget } from "./highlight-popover";
import { useReaderGestures } from "./reader-gestures";
import { KEYBOARD_ZOOM, useTrackpadZoom, zoomByKey } from "./reader-zoom";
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
  const [searchParams, setSearchParams] = useSearchParams();
  // Read once: where to open is dropped from the address once the Book has
  // opened, so a reload or a return opens at the Reading position again.
  const [at] = useState(() => openAtIn(searchParams));

  useEffect(() => {
    let cancelled = false;
    library
      .open(id, at)
      .then((outcome) => {
        if (cancelled) return;
        setState(
          outcome.status === "opened"
            ? { kind: "opened", reading: outcome.reading }
            : { kind: "failed", problem: outcome },
        );
      })
      .catch(() => {
        if (!cancelled)
          setState({ kind: "failed", problem: { status: "failed", reason: "unreadable" } });
      });
    return () => {
      cancelled = true;
    };
  }, [library, id, at]);

  const settled = state.kind !== "opening";
  const asksWhere = searchParams.has(FROM_PARAM) || searchParams.has(CHAPTER_PARAM);
  useEffect(() => {
    if (!settled || !asksWhere) return;
    setSearchParams(
      (current) => {
        const kept = new URLSearchParams(current);
        kept.delete(FROM_PARAM);
        kept.delete(CHAPTER_PARAM);
        return kept;
      },
      { replace: true },
    );
  }, [settled, asksWhere, setSearchParams]);

  const onNotShown = useCallback(
    (error: unknown) =>
      setState((current) => {
        if (current.kind !== "opened") return current;
        return {
          kind: "failed",
          problem: isEngineProblem({ reading: current.reading, error })
            ? { status: "failed", reason: "engine-not-loaded" }
            : { status: "failed", reason: "damaged", book: current.reading.book },
        };
      }),
    [],
  );

  switch (state.kind) {
    case "opening":
      return (
        <div
          {...readerThemeProps(readingSettings.theme)}
          className="min-h-dvh bg-reader-backdrop max-md:bg-reader-page"
        >
          <p role="status" className="sr-only">
            {t("reader.opening")}
          </p>
        </div>
      );
    case "failed":
      return <BookError problem={state.problem} />;
    case "opened":
      return <Reader reading={state.reading} onNotShown={onNotShown} />;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

const CHROME_BUTTON =
  "flex size-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-hover";

/**
 * The phone reader's bands (Reader): the page frame sits between them, and the
 * chrome lies over it, so showing or hiding the chrome never lays the Book out
 * again. The top band holds the running head, or the top bar; the bottom band
 * the Page, or the chrome's footer, which rises higher. Each clears the
 * notch or the home indicator of an installed app.
 */
const PHONE_BANDS =
  "[--phone-reader-top:calc(env(safe-area-inset-top)+52px)] [--phone-reader-bottom:max(48px,calc(env(safe-area-inset-bottom)+36px))]";
// The focus ring sits inside the zone: the page frame's edges would clip one outside it.
const TURN_ZONE = "cursor-default bg-transparent focus-visible:-outline-offset-4";
// WIDE_MIN_WIDTH in @margin/epub counts 160 px for these two buttons, the
// gaps beside them and the reader area's padding (2 × 52 + 2 × 12 + 2 × 16).
const TURN_BUTTON =
  "flex size-[52px] shrink-0 items-center self-center justify-center rounded-full border-[1.5px] border-line bg-reader-chrome text-ink transition-transform duration-(--motion-press) hover:bg-hover active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100";

/**
 * The sheet open with the Book, if any. On wide windows (WIDE_MIN_WIDTH in
 * @margin/epub) Contents is a side panel and Text & theme a popover under Aa.
 */
type OpenSheet = "contents" | "text-and-theme" | null;

/** The search parameter naming a Highlight to open the Book at (`/read/:id?highlight=`). */
const OPEN_AT_PARAM = "highlight";

/** The search parameter holding the query on `/read/:id/search`. */
const QUERY_PARAM = "q";

/** Navigation state of `/read/:id/search` opened from the reader, so closing it goes back there. */
interface SearchRouteState {
  fromReader: true;
}

/** The navigation state of `/read/:id/search`, or null when it wasn't opened from the reader. */
function parseSearchRouteState(state: unknown): SearchRouteState | null {
  const fromReader =
    typeof state === "object" &&
    state !== null &&
    "fromReader" in state &&
    state.fromReader === true;
  return fromReader ? { fromReader } : null;
}

/** The search parameters naming where to open a Book other than its Reading position. */
const FROM_PARAM = "from";
const FROM_START = "start";
const CHAPTER_PARAM = "chapter";

/**
 * Where the reader opens a Book: `/read/:id` at its Reading position,
 * `?from=start` at its first Screen (Read again), `?chapter=` at the start of
 * a chapter, by its number in the contents (from 1).
 */
export function readerAt({ bookId, at }: { bookId: string; at: OpenAt }): string {
  switch (at.kind) {
    case "reading-position":
      return `/read/${bookId}`;
    case "start":
      return `/read/${bookId}?${new URLSearchParams({ [FROM_PARAM]: FROM_START }).toString()}`;
    case "chapter":
      return `/read/${bookId}?${new URLSearchParams({ [CHAPTER_PARAM]: String(at.chapter) }).toString()}`;
    default: {
      const _exhaustive: never = at;
      return _exhaustive;
    }
  }
}

/** Where the address asks to open the Book; anything it doesn't name opens at the Reading position. */
function openAtIn(searchParams: URLSearchParams): OpenAt {
  if (searchParams.get(FROM_PARAM) === FROM_START) return { kind: "start" };
  const chapter = Number(searchParams.get(CHAPTER_PARAM));
  if (Number.isInteger(chapter) && chapter >= 1) return { kind: "chapter", chapter };
  return { kind: "reading-position" };
}

/** Where the reader opens a Book at one of its Highlights, on the Screen holding it. */
export function readerAtHighlight({
  bookId,
  highlightId,
}: {
  bookId: string;
  highlightId: HighlightId;
}): string {
  return `/read/${bookId}?${new URLSearchParams({ [OPEN_AT_PARAM]: highlightId }).toString()}`;
}

const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });

/**
 * A Highlight on the Screen showing, placed for its Note: which Screen of a
 * Spread it starts on, how far below the page frame's top its first line is,
 * and the top right corner of its last line in the page frame, for a marker.
 */
interface NotePlace {
  highlight: Highlight;
  side: MarginSide;
  top: number;
  marker: Point;
}

/** Words selected with the keyboard, counted on the Screen showing (BookView.selectWords). */
interface KeyboardSelection {
  first: number;
  last: number;
}

const KEYBOARD_SELECTION = {
  "aria-describedby": "reader-keyboard-selection",
  "aria-keyshortcuts": "Shift+ArrowRight Shift+ArrowLeft Shift+ArrowDown Shift+ArrowUp",
};

/** A PDF Book's Pages zoom from the keyboard too. */
const KEYBOARD_IN_PDF = {
  "aria-describedby": `${KEYBOARD_SELECTION["aria-describedby"]} ${KEYBOARD_ZOOM["aria-describedby"]}`,
  "aria-keyshortcuts": `${KEYBOARD_SELECTION["aria-keyshortcuts"]} ${KEYBOARD_ZOOM["aria-keyshortcuts"]}`,
};

/** The arrow keys that, with Shift, select text from the keyboard. */
const SELECTION_KEYS = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"] as const;
type SelectionKey = (typeof SELECTION_KEYS)[number];

function isSelectionKey(key: string): key is SelectionKey {
  return SELECTION_KEYS.some((selectionKey) => selectionKey === key);
}

/**
 * The keyboard selection after a Shift+arrow key, among `count` words: Right
 * and Left move where it ends, Down and Up move it all a word on or back. The
 * first key selects the Screen's first word.
 */
function nextKeyboardSelection({
  current,
  key,
  count,
}: {
  current: KeyboardSelection | null;
  key: SelectionKey;
  count: number;
}): KeyboardSelection {
  if (!current) return { first: 0, last: 0 };
  const { first, last } = current;
  const length = last - first;
  switch (key) {
    case "ArrowRight":
      return { first, last: Math.min(last + 1, count - 1) };
    case "ArrowLeft":
      return { first, last: Math.max(last - 1, first) };
    case "ArrowDown": {
      const start = Math.min(first + 1, count - 1 - length);
      return { first: start, last: start + length };
    }
    case "ArrowUp": {
      const start = Math.max(first - 1, 0);
      return { first: start, last: start + length };
    }
    default: {
      const _exhaustive: never = key;
      return _exhaustive;
    }
  }
}

/** DesktopReader: the Book in Screens, with its chrome and footer. */
function Reader({
  reading,
  onNotShown,
}: {
  reading: ReadingBook;
  onNotShown: (error: unknown) => void;
}) {
  const { library, readingSettings, changeReadingSettings } = useLibrary();
  const reducedMotion = usePrefersReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const pageFrame = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const view = useRef<ReadingView | null>(null);
  // How the text should look now; the Book is shown with it, then kept in step.
  const style = useRef<BookStyle | null>(null);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  // Null until the first Screen is laid out.
  const [place, setPlace] = useState<ScreenPlace | null>(null);
  const [screen, setScreen] = useState<Pick<ShownScreen, "location" | "range" | "text"> | null>(
    null,
  );
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [atEnd, setAtEnd] = useState(false);
  const [status, setStatus] = useState<BookStatus>(reading.book.status);
  // Counts Screens shown, so every Page turn is announced, even one that stays on the same Page.
  const [screens, setScreens] = useState(0);
  // Counts changes of a PDF Book's zoom, which move what is on its Pages.
  const [zooms, setZooms] = useState(0);
  const [chromeShown, setChromeShown] = useState(true);
  const wide = useMediaQuery(`(min-width: ${WIDE_MIN_WIDTH}px)`);
  // Below DESKTOP_MIN_WIDTH the phone artboards: Reader, ReaderType, ReaderToc.
  const phone = !useDesktopLayout();
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  // The Highlights the Book should draw, for a Book shown after they load.
  const highlightsToDraw = useRef<Highlight[]>([]);
  // What the Highlight popover is open on, if anything.
  const [popover, setPopover] = useState<PopoverTarget | null>(null);
  // Whether the popover was opened from the keyboard, so takes focus.
  const [popoverFocus, setPopoverFocus] = useState(false);
  const keyboardSelection = useRef<KeyboardSelection | null>(null);
  // The text last selected with the keyboard, for screen readers.
  const [selectedText, setSelectedText] = useState("");
  const [toast, setToast] = useToast();
  const [openNote, setOpenNote] = useState<OpenNote | null>(null);
  // A Note whose Edit note button should take focus: just saved in its margin column.
  const [focusNote, setFocusNote] = useState<HighlightId | null>(null);
  const [notePlaces, setNotePlaces] = useState<NotePlace[]>([]);
  // Set once the Book is shown, so the Notes are placed on its first Screen.
  const [bookShown, setBookShown] = useState(false);
  const readerArea = useRef<HTMLElement>(null);
  const readerAreaWidth = useElementWidth(readerArea);
  // Margin columns depend on the reader area's width alone (the Contents side
  // panel narrows it): never on the Notes, so writing one never lays the Book out again.
  const marginColumns = wide && (readerAreaWidth ?? 0) >= MARGIN_NOTES_MIN_WIDTH;
  const navigate = useNavigate();
  const location = useLocation();
  // `/read/:id/search`: search shows over the Book, which stays laid out behind it.
  const searching = useMatch("/read/:id/search") !== null;
  // The Search match marked on the Screen, after jumping to a result.
  const [searchMatch, setSearchMatch] = useState<TextRange | null>(null);
  // Going back to the results clears it. A result is picked while search is
  // still showing, so only search opening again clears it, not search showing.
  const [wasSearching, setWasSearching] = useState(searching);
  if (searching !== wasSearching) {
    setWasSearching(searching);
    if (searching) setSearchMatch(null);
  }
  // The query last searched, kept for opening search again.
  // At first, any query in the address.
  const lastQuery = useRef(new URLSearchParams(location.search).get(QUERY_PARAM) ?? "");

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
    let shown: ReadingView | null = null;
    const bookId = reading.book.id;
    showReading({
      reading,
      container,
      style: initialStyle,
      onRelocate: ({ location: at, place: shownAt, range, text, cause, atEnd: lastScreen }) => {
        if (cancelled) return;
        // A selection or an open Highlight belongs to the Screen it was on.
        shown?.clearSelection();
        keyboardSelection.current = null;
        setPopover(null);
        // A Note just saved has had the focus; one shown again later doesn't take it.
        setFocusNote(null);
        setPlace(shownAt);
        setScreen({ location: at, range, text });
        setAtEnd(lastScreen);
        setScreens((count) => count + 1);
        if (cause === "page-turn") {
          // A Page turn means the Book is being read (Book status rules in CONTEXT.md).
          setStatus("READING");
          // The Search match clears on the next Page turn.
          setSearchMatch(null);
        }
        // Not waited for: the library applies its writes in order before any later read.
        void library.recordPosition({ bookId, cause, ...at }).catch(() => {});
      },
      onZoom: () => {
        if (cancelled) return;
        // The popover hangs over text that moved away; Note markers follow theirs.
        shown?.clearSelection();
        keyboardSelection.current = null;
        setPopover(null);
        if (highlightsToDraw.current.some(({ note }) => note !== null)) {
          setZooms((count) => count + 1);
        }
      },
    })
      .then((bookView) => {
        if (cancelled) return bookView.destroy();
        shown = bookView;
        view.current = bookView;
        bookView.setHighlights(toDrawn(highlightsToDraw.current));
        setBookShown(true);
        // Reading settings changed while the Book was being laid out.
        if (style.current && style.current !== initialStyle) {
          void bookView.setStyle(style.current).catch(() => {});
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) onNotShown(error);
      });
    return () => {
      cancelled = true;
      shown?.destroy();
      view.current = null;
    };
  }, [library, reading, onNotShown]);

  // Sync (#96, #101): a Reading position recorded on another Device moves
  // this Screen there; Highlights and Bookmarks made, changed or deleted on
  // another Device show at once; a Book taking the id the Account knows it by
  // opens under it.
  useEffect(() => {
    const bookId = reading.book.id;
    return library.onSyncedChanges((changes) => {
      for (const change of changes) {
        if (change.kind === "reading-position" && change.bookId === bookId) {
          void view.current?.follow(change.location).catch(() => {});
        }
        if (change.kind === "book-id-changed" && change.from === bookId) {
          void navigate(`/read/${change.to}`, { replace: true });
        }
      }
      if (changes.some((change) => change.kind === "highlight" && change.bookId === bookId)) {
        library
          .highlights(bookId)
          .then(setHighlights)
          .catch(() => {});
      }
      if (changes.some((change) => change.kind === "bookmark" && change.bookId === bookId)) {
        library
          .bookmarks(bookId)
          .then(setBookmarks)
          .catch(() => {});
      }
    });
  }, [library, reading, navigate]);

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

  useEffect(() => {
    let cancelled = false;
    library
      .highlights(reading.book.id)
      .then((saved) => {
        if (!cancelled) setHighlights(saved);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [library, reading]);

  useEffect(() => {
    highlightsToDraw.current = highlights;
    view.current?.setHighlights(toDrawn(highlights));
  }, [highlights]);

  useEffect(() => {
    if (searchMatch) view.current?.showSearchMatch(searchMatch);
    else view.current?.clearSearchMatch();
  }, [searchMatch]);

  // Opened at a Highlight (Open in book, on Notes & highlights): once the Book
  // is shown, jump to the Screen holding it, then drop it from the address so
  // a reload or a return opens at the Reading position again.
  const [searchParams, setSearchParams] = useSearchParams();
  const openAtParam = searchParams.get(OPEN_AT_PARAM);
  useEffect(() => {
    if (openAtParam === null || !bookShown) return;
    // Anything but a Highlight id finds no Highlight.
    const openAt = isHighlightId(openAtParam) ? openAtParam : null;
    let cancelled = false;
    library
      .highlights(reading.book.id)
      .then((saved) => {
        if (cancelled) return;
        const target = saved.find(({ id }) => id === openAt);
        if (target) void view.current?.goTo(startOf(target)).catch(() => {});
        setSearchParams({}, { replace: true });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [library, reading, openAtParam, bookShown, setSearchParams]);

  // Place the Notes after each Screen change (a turn, a jump, a layout, a zoom) and Highlight change.
  useEffect(() => {
    const frame = pageFrame.current?.getBoundingClientRect();
    if (!frame || !bookShown) return;
    const middle = frame.left + frame.width / 2;
    setNotePlaces(
      (view.current?.highlightPlaces() ?? []).flatMap(({ id, first, last }) => {
        const highlight = highlights.find((saved) => saved.id === id);
        if (!highlight) return [];
        return [
          {
            highlight,
            side: (first.left + first.right) / 2 < middle ? "left" : "right",
            top: first.top - frame.top,
            marker: { x: last.right - frame.left, y: last.top - frame.top },
          },
        ];
      }),
    );
  }, [screens, zooms, highlights, bookShown, marginColumns]);

  const closePopover = useCallback(() => {
    view.current?.clearSelection();
    keyboardSelection.current = null;
    setPopover(null);
  }, []);

  const refreshHighlights = async () => {
    const saved = await library.highlights(reading.book.id);
    setHighlights(saved);
    return saved;
  };

  /** The saved Highlight with an id the Book handed over (a tapped one), if any. */
  const highlightById = (id: string) => highlights.find((saved) => saved.id === id);
  const inMargin = (id: HighlightId) =>
    marginColumns && notePlaces.some(({ highlight }) => highlight.id === id);
  /** What is in the note field while it is open on a Highlight, else null. */
  const draftFor = (id: HighlightId) =>
    openNote?.mode === "writing" && openNote.highlightId === id ? openNote.draft : null;

  /** Open a Note, or its field, in place of the popover. */
  const showNote = (open: OpenNote) => {
    closePopover();
    // Below the wide layout the other sheets rise from the same edge as the Note's.
    if (!wide) setSheet(null);
    setFocusNote(null);
    setOpenNote(open);
  };

  /** Open the note field on a Highlight, with its Note to edit if it has one. */
  const writeNote = (highlight: Highlight) =>
    showNote({ mode: "writing", highlightId: highlight.id, draft: highlight.note ?? "" });

  const noteFromPopover = async () => {
    if (!popover) return;
    try {
      switch (popover.kind) {
        case "selection": {
          // A Note needs a Highlight: text not highlighted yet becomes a Yellow one.
          const { box: _box, ...passage } = popover.selection;
          const made = await library.addHighlight({
            bookId: reading.book.id,
            colour: "YELLOW",
            ...passage,
          });
          await refreshHighlights();
          if (made) writeNote(made);
          else closePopover();
          return;
        }
        case "highlight":
          writeNote(highlightById(popover.highlight.id) ?? popover.highlight);
          return;
        default: {
          const _exhaustive: never = popover;
          return _exhaustive;
        }
      }
    } catch {
      // Unchanged: nothing was highlighted, so there is nothing to write on.
    }
  };

  const noteActions = (highlight: Highlight): NoteActions => ({
    onDraft: (draft) =>
      setOpenNote((open) =>
        open?.mode === "writing" && open.highlightId === highlight.id ? { ...open, draft } : open,
      ),
    onSave: () => {
      const draft = draftFor(highlight.id);
      if (draft === null) return;
      void (async () => {
        try {
          await library.setNote({ highlightId: highlight.id, note: draft });
          await refreshHighlights();
          setToast(t("note.saved"));
          if (inMargin(highlight.id)) {
            // The column shows the Note anyway; Edit note takes the focus.
            setOpenNote(null);
            setFocusNote(highlight.id);
          } else if (phone) {
            // ReaderSelect: the sheet goes, leaving its marker (which takes the focus) and the toast.
            setOpenNote(null);
            setFocusNote(highlight.id);
          } else {
            setOpenNote({ mode: "reading", highlightId: highlight.id });
          }
        } catch {
          // Unsaved: the field stays open with what was written.
        }
      })();
    },
    onCancel: () =>
      // Cancel keeps the Highlight; a Note it already had is shown again in the sheet.
      setOpenNote(
        highlight.note !== null && !inMargin(highlight.id)
          ? { mode: "reading", highlightId: highlight.id }
          : null,
      ),
    onEdit: () => writeNote(highlight),
    onDelete: () => {
      void (async () => {
        try {
          await library.clearNote(highlight.id);
          await refreshHighlights();
          setOpenNote(null);
        } catch {
          // Unchanged: the Note stays while it stays saved.
        }
      })();
    },
  });

  const pickColour = async (colour: HighlightColour) => {
    try {
      if (!popover) return;
      switch (popover.kind) {
        case "selection": {
          const { box, ...passage } = popover.selection;
          const saved = await library.addHighlight({
            bookId: reading.book.id,
            colour,
            ...passage,
          });
          view.current?.clearSelection();
          await refreshHighlights();
          setPopover(saved ? { kind: "highlight", highlight: saved, box } : null);
          return;
        }
        case "highlight": {
          const { highlight, box } = popover;
          if (highlight.colour === colour) return;
          await library.recolourHighlight({ highlightId: highlight.id, colour });
          await refreshHighlights();
          setPopover({ kind: "highlight", highlight: { ...highlight, colour }, box });
          return;
        }
        default: {
          const _exhaustive: never = popover;
          return _exhaustive;
        }
      }
    } catch {
      // Unchanged: the Book keeps showing what is saved.
    }
  };

  const copy = async () => {
    if (!popover) return;
    const { text } = aboutTarget(popover);
    closePopover();
    try {
      await navigator.clipboard.writeText(text);
      setToast(t("highlight.copied"));
    } catch {
      // The browser refused the clipboard: nothing was copied, so nothing to confirm.
    }
  };

  const deleteHighlight = async () => {
    if (popover?.kind !== "highlight") return;
    const highlightId = popover.highlight.id;
    closePopover();
    // Its Note goes with it.
    setOpenNote((open) => (open?.highlightId === highlightId ? null : open));
    try {
      await library.deleteHighlight(highlightId);
      await refreshHighlights();
    } catch {
      // Unchanged: the Highlight stays drawn while it stays saved.
    }
  };

  const openHighlight = ({ id, box }: HighlightHit) => {
    const highlight = highlightById(id);
    if (!highlight) return;
    setPopoverFocus(false);
    setPopover({ kind: "highlight", highlight, box });
  };

  /** Select words with Shift and an arrow key (ADR-0004), and offer the popover over them. */
  const selectByKey = (key: SelectionKey) => {
    const count = view.current?.wordsOnScreen() ?? 0;
    if (count === 0) return;
    const next = nextKeyboardSelection({ current: keyboardSelection.current, key, count });
    const selection = view.current?.selectWords(next);
    if (!selection) return;
    keyboardSelection.current = next;
    setSelectedText(selection.text);
    setPopoverFocus(true);
    setPopover({ kind: "selection", selection });
  };

  const next = useCallback(() => void view.current?.next(), []);
  const prev = useCallback(() => void view.current?.prev(), []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Search covers the Book: its keys are its own.
      if (searching) return;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      // Arrow keys inside a control (the sheet's radio groups) belong to it.
      if (event.target instanceof Element && event.target.closest("input, select, textarea"))
        return;
      if (event.shiftKey && isSelectionKey(event.key)) {
        // Not from inside a sheet: the selection would open behind it.
        if (event.target instanceof Element && event.target.closest("dialog")) return;
        selectByKey(event.key);
      } else if (event.key === "Escape" && popover) closePopover();
      else if (zoomByKey({ zoom: view.current?.zoom ?? null, event })) {
        // Zoomed, or moved around the zoomed page.
      } else if (event.key === "ArrowRight" || event.key === "PageDown") next();
      else if (event.key === "ArrowLeft" || event.key === "PageUp") prev();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [next, prev, popover, closePopover, searching]);

  useTrackpadZoom({ overlay, view });
  const gestures = useReaderGestures({
    view,
    popoverOpen: popover !== null,
    onForward: next,
    onBack: prev,
    onSelect: (selection) => {
      keyboardSelection.current = null;
      setPopoverFocus(false);
      setPopover({ kind: "selection", selection });
    },
    onOpenHighlight: openHighlight,
    onDismiss: closePopover,
  });

  // The Bookmarks on the Screen showing now: the toggle removes these, or adds one.
  const onScreen = screen ? bookmarks.filter((at) => isOnScreen({ at, screen: screen.range })) : [];
  const bookmarking = useRef(false);
  const toggleBookmark = async () => {
    if (!screen || bookmarking.current) return;
    bookmarking.current = true;
    const bookId = reading.book.id;
    try {
      if (onScreen.length > 0) {
        await Promise.all(onScreen.map(({ id }) => library.removeBookmark(id)));
      } else {
        await library.addBookmark({ bookId, text: screen.text, ...screen.location });
      }
      setBookmarks(await library.bookmarks(bookId));
    } catch {
      // Unchanged: the toggle keeps showing what is saved.
    } finally {
      bookmarking.current = false;
    }
  };

  const goTo = (location: BookLocation) => {
    setSheet(null);
    void view.current?.goTo(location).catch(() => {});
  };
  const goToChapter = (number: number) => {
    const start = chapterStart({ reading, number });
    if (start) goTo(start);
  };

  // The Page in chapter the phone footer's slider was dragged to, until the
  // Book has gone there; jumps run one at a time, to the last Page asked for.
  const [scrubbedTo, setScrubbedTo] = useState<number | null>(null);
  const scrub = useRef<{ running: boolean; next: BookLocation | null }>({
    running: false,
    next: null,
  });
  const scrubTo = (pageInChapter: number) => {
    const start = place && pageInChapterStart({ reading, place, pageInChapter });
    if (!start) return;
    setScrubbedTo(pageInChapter);
    scrub.current.next = start;
    if (scrub.current.running) return;
    scrub.current.running = true;
    void (async () => {
      for (let at = scrub.current.next; at !== null; at = scrub.current.next) {
        scrub.current.next = null;
        await view.current?.goTo(at).catch(() => {});
      }
      scrub.current.running = false;
      setScrubbedTo(null);
    })();
  };

  /** Title of the chapter a Bookmark is in, or null before the first. */
  const chapterOf = (bookmark: Bookmark): string | null => {
    if (reading.kind === "pdf") return reading.locate(bookmark.page).chapter?.title ?? null;
    return bookmark.kind === "epub" ? (reading.locate(bookmark.cfi).chapter?.title ?? null) : null;
  };

  const toggleSheet = (which: Exclude<OpenSheet, null>) => {
    // Below the wide layout every sheet rises from the bottom edge: one at a time.
    if (!wide) setOpenNote(null);
    setSheet((open) => (open === which ? null : which));
  };

  const closeSheet = useCallback(() => setSheet(null), []);

  const bookPath = `/read/${reading.book.id}`;
  const searchPath = (query: string) =>
    query === ""
      ? `${bookPath}/search`
      : `${bookPath}/search?${new URLSearchParams({ [QUERY_PARAM]: query }).toString()}`;

  const openSearch = () => {
    closePopover();
    setSheet(null);
    setOpenNote(null);
    void navigate(searchPath(lastQuery.current), {
      state: { fromReader: true } satisfies SearchRouteState,
    });
  };

  const changeQuery = (query: string) => {
    lastQuery.current = query;
    // Keeps the navigation state, so closing search still goes back to the reader.
    void navigate(searchPath(query), {
      replace: true,
      state: parseSearchRouteState(location.state),
    });
  };

  const closeSearch = () => {
    if (parseSearchRouteState(location.state)) void navigate(-1);
    else void navigate(bookPath, { replace: true });
  };

  /** Jump to a result: the Screen holding it, with the Search match marked. */
  const pickResult = (hit: SearchHit) => {
    setSearchMatch(hit);
    void navigate(bookPath);
    const start = startOf(hit);
    void view.current?.goTo(start).catch(() => {});
  };

  // Results open on top of the reader: going back returns to them.
  const backToResults = () => void navigate(-1);

  const textAndThemeSheet = (placement: ComponentProps<typeof TextAndThemeSheet>["placement"]) => (
    <TextAndThemeSheet
      id="text-and-theme"
      placement={placement}
      bookKind={reading.kind}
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

  /** A margin column's Notes: those of the Screen on its side, and the note field if open there. */
  const marginColumn = (side: MarginSide) => (
    <MarginColumn
      side={side}
      notes={notePlaces.flatMap(({ highlight, side: placed, top }) => {
        const { id } = highlight;
        const draft = draftFor(id);
        if (placed !== side || (highlight.note === null && draft === null)) return [];
        return [
          {
            id,
            top,
            content: (
              <MarginNote
                highlight={highlight}
                draft={draft}
                focusEdit={focusNote === id}
                actions={noteActions(highlight)}
              />
            ),
          },
        ];
      })}
    />
  );

  const noteMarkers = notePlaces.flatMap(({ highlight, marker }) =>
    highlight.note === null
      ? []
      : [
          <NoteMarker
            key={highlight.id}
            highlight={highlight}
            at={marker}
            focus={focusNote === highlight.id}
            onOpen={() => showNote({ mode: "reading", highlightId: highlight.id })}
          />,
        ],
  );

  // The Note open in the sheet: below the margin columns' width, or when its
  // passage isn't on the Screen showing.
  const noteInSheet = openNote && !inMargin(openNote.highlightId) ? openNote : null;
  const sheetHighlight = noteInSheet ? highlightById(noteInSheet.highlightId) : undefined;
  const SheetForNote = phone ? PhoneNoteSheet : NoteSheet;
  const noteSheet =
    noteInSheet && sheetHighlight ? (
      <SheetForNote
        key={sheetHighlight.id}
        highlight={sheetHighlight}
        open={noteInSheet}
        actions={noteActions(sheetHighlight)}
        onClose={() => setOpenNote(null)}
      />
    ) : null;

  const markFinished = () => {
    library
      .markFinished(reading.book.id)
      .then(() => {
        setStatus("FINISHED");
        const { to, state } = finishedScreen(reading.book.id);
        return navigate(to, { state });
      })
      .catch((error: unknown) =>
        reportError(new Error(`Marking Book ${reading.book.id} finished failed`, { cause: error })),
      );
  };

  const bookmarked = onScreen.length > 0;

  const searchButton = (
    <button
      type="button"
      aria-label={t("reader.search")}
      className={CHROME_BUTTON}
      onClick={openSearch}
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
      >
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4.5 4.5" />
      </svg>
    </button>
  );

  const contentsButton = (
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
  );

  const bookmarkButton = (
    <button
      type="button"
      aria-label={t("reader.bookmark")}
      aria-pressed={bookmarked}
      disabled={!screen}
      className={cn(
        CHROME_BUTTON,
        "disabled:opacity-50",
        // The phone top bar marks a bookmarked Screen in the accent.
        phone && bookmarked && "text-reader-accent",
      )}
      onClick={() => void toggleBookmark()}
    >
      <svg
        aria-hidden="true"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill={bookmarked ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      >
        <path d="M6 4h12v17l-6-4-6 4z" />
      </svg>
    </button>
  );

  const textAndThemeButton = (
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
  );

  /*
    What lies on the Book in the page frame. Turn zones: left third back,
    right third forward, centre shows or hides the chrome. Text is selected
    and Highlights opened from here too (ADR-0004), as the Book's frame takes
    no input.
  */
  const onTheBook = (
    <>
      <div ref={host} className="peer absolute inset-0" />
      <div
        ref={overlay}
        className={cn(
          "absolute inset-0 grid grid-cols-3 select-none [-webkit-touch-callout:none]",
          // A pinch zooms a PDF Book's page, not the window.
          reading.kind === "pdf" ? "touch-none" : "touch-pinch-zoom",
        )}
        onPointerDown={gestures.onPointerDown}
        onPointerMove={gestures.onPointerMove}
        onPointerUp={gestures.onPointerUp}
        onPointerCancel={gestures.onPointerCancel}
        onContextMenu={gestures.onContextMenu}
        onClickCapture={gestures.onClickCapture}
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
      {marginColumns ? null : noteMarkers}
      {popover ? (
        <HighlightPopover
          frame={pageFrame}
          target={popover}
          phone={phone}
          takeFocus={popoverFocus}
          onPick={(colour) => void pickColour(colour)}
          onNote={() => void noteFromPopover()}
          onCopy={() => void copy()}
          onDelete={() => void deleteHighlight()}
        />
      ) : null}
      {searchMatch ? (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-[6] flex justify-center">
          <button
            type="button"
            className="pointer-events-auto flex h-10 items-center gap-1.5 rounded-full border-[1.5px] border-line bg-reader-chrome pr-4 pl-3 text-sm font-semibold text-ink shadow-reader-popover hover:bg-hover"
            onClick={backToResults}
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15 5l-7 7 7 7" />
            </svg>
            {t("reader.backToResults")}
          </button>
        </div>
      ) : null}
    </>
  );

  const lastScreen = atEnd ? (
    <LastScreen finished={status === "FINISHED"} onMarkFinished={markFinished} />
  ) : null;

  const offScreen = (
    <>
      <p id="reader-keyboard-selection" hidden>
        {t("reader.keyboardSelection")}
      </p>
      <p id="reader-keyboard-zoom" hidden>
        {t("reader.keyboardZoom")}
      </p>
      <p aria-live="polite" className="sr-only">
        {popover?.kind === "selection" && popoverFocus ? selectedText : ""}
      </p>
      <p role="status" className="sr-only">
        {place ? t("reader.page", { page: place.page, pageCount: place.pageCount }) : ""}
        {/* A changed text node makes screen readers announce the same words again. */}
        {screens % 2 === 0 ? "" : "\u00a0"}
      </p>
      {searching ? (
        <BookSearch
          reading={reading}
          phone={phone}
          initialQuery={searchParams.get(QUERY_PARAM) ?? ""}
          onQueryChange={changeQuery}
          onPick={pickResult}
          onClose={closeSearch}
        />
      ) : null}
    </>
  );

  const chapter = place?.chapter ?? null;

  // One tree at every width: crossing DESKTOP_MIN_WIDTH changes classes and
  // the chrome around the page frame, never the frame itself, so the Book
  // stays shown (it lives in `host`) and keeps the Reading position.
  return (
    <div
      ref={root}
      {...readerThemeProps(readingSettings.theme)}
      className={
        phone
          ? cn("relative h-dvh overflow-hidden bg-reader-page text-ink", PHONE_BANDS)
          : "relative flex h-dvh flex-col overflow-hidden bg-reader-backdrop text-ink"
      }
    >
      {/*
        The top bar and footer keep fixed heights: a band that grew or shrank
        as its text changed would lay the Book out again on a Page turn. On
        phones they lie over the page frame instead (PHONE_BANDS).
      */}
      <header
        // On phones the opening state covers it until the first Screen is laid out.
        hidden={!chromeShown || (phone && place === null)}
        inert={searching}
        id="reader-top-bar"
        className={
          phone
            ? "absolute inset-x-0 top-0 z-10 flex h-(--phone-reader-top) items-center gap-0.5 border-b border-line bg-reader-chrome px-1.5 pt-[env(safe-area-inset-top)]"
            : "flex h-16 shrink-0 items-center gap-2 border-b border-line bg-reader-chrome px-[clamp(8px,2vw,16px)]"
        }
      >
        {phone ? (
          <>
            <Link
              to="/library"
              aria-label={t("reader.library")}
              className={cn(CHROME_BUTTON, "no-underline")}
            >
              <svg
                aria-hidden="true"
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M15 5l-7 7 7 7" />
              </svg>
            </Link>
            <div className="flex min-w-0 flex-1 flex-col items-center gap-px">
              <p className="m-0 max-w-full truncate font-display text-[17px] leading-[22px] font-extrabold tracking-[-0.01em]">
                {reading.book.title}
              </p>
              {reading.book.author ? (
                <p className="m-0 max-w-full truncate text-xs leading-4 text-ink-2">
                  {reading.book.author}
                </p>
              ) : null}
            </div>
            {searchButton}
            {contentsButton}
            {bookmarkButton}
            {textAndThemeButton}
          </>
        ) : (
          <>
            <LibraryLink iconOnlyOnPhone />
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
            {searchButton}
            {contentsButton}
            {bookmarkButton}
            {/* The popover hangs from this wrapper, under Aa. */}
            <div className="relative shrink-0">
              {textAndThemeButton}
              {wide && sheet === "text-and-theme" ? textAndThemeSheet("popover") : null}
            </div>
          </>
        )}
      </header>

      {/*
        The Contents side panel and the page frame share this row, so the frame
        narrows while the panel is open and the Book lays out again, keeping
        the Reading position. Below the wide layout Contents is a bottom sheet.
      */}
      <div
        inert={searching}
        className={
          phone
            ? "absolute inset-x-0 top-(--phone-reader-top) bottom-(--phone-reader-bottom) flex"
            : "flex min-h-0 flex-1"
        }
      >
        {!phone && sheet === "contents" ? (
          <ContentsSheet
            id="contents"
            placement={wide ? "side" : "bottom"}
            chapters={reading.chapters}
            currentChapter={chapter?.number ?? null}
            bookmarks={bookmarks}
            onGoToChapter={goToChapter}
            onGoToBookmark={goTo}
            onClose={closeSheet}
          />
        ) : null}
        <main
          ref={readerArea}
          aria-label={reading.book.title}
          {...(reading.kind === "epub" ? KEYBOARD_SELECTION : KEYBOARD_IN_PDF)}
          className={cn(
            "flex min-w-0 flex-1 items-stretch justify-center",
            wide && "gap-3 px-4 py-8",
          )}
        >
          {wide ? <TurnButton direction="previous" onClick={prev} /> : null}
          {marginColumns ? marginColumn("left") : null}
          {/* The page frame: the Book on the page colour, framed on the backdrop when wide. */}
          <div
            ref={pageFrame}
            data-testid="page-frame"
            className={cn(
              "relative min-w-0 flex-1 bg-reader-page",
              wide && "max-w-[1080px] rounded-sm shadow-reader-page",
            )}
          >
            {onTheBook}
            {phone ? null : lastScreen}
            {place || phone ? null : <LayingOut reading={reading} />}
          </div>
          {marginColumns ? marginColumn("right") : null}
          {wide ? <TurnButton direction="next" onClick={next} /> : null}
        </main>
      </div>

      {phone ? (
        <>
          {/* Under the chrome: the running head, and a ribbon on a bookmarked Screen. */}
          {chromeShown ? null : (
            <>
              <p className="absolute inset-x-0 top-0 m-0 flex h-(--phone-reader-top) items-end justify-center truncate px-12 pb-3 text-[13px] text-ink-2">
                {chapter
                  ? t("reader.runningHead", {
                      title: reading.book.title,
                      chapter: chapter.title || t("contents.untitled"),
                    })
                  : reading.book.title}
              </p>
              {bookmarked ? (
                <svg
                  aria-hidden="true"
                  width="18"
                  height="44"
                  viewBox="0 0 18 44"
                  className="absolute top-0 right-[26px] fill-reader-accent"
                >
                  <path d="M0 0h18v44l-9-7-9 7z" />
                </svg>
              ) : null}
            </>
          )}
          {/* The bottom: Mark as finished over the footer, or over the Page when the chrome is hidden. */}
          <div inert={searching} className="absolute inset-x-0 bottom-0 z-10 flex flex-col">
            <div className="relative">{lastScreen}</div>
            {chromeShown ? null : (
              <p className="m-0 flex h-(--phone-reader-bottom) items-center justify-end px-6 pb-[env(safe-area-inset-bottom)] text-[13px] text-ink-2 tabular-nums">
                {place ? t("reader.page", { page: place.page, pageCount: place.pageCount }) : null}
              </p>
            )}
            <footer
              hidden={!chromeShown}
              id="reader-footer"
              className="flex flex-col gap-1 border-t border-line bg-reader-chrome px-3.5 pt-3 pb-[max(20px,calc(env(safe-area-inset-bottom)+8px))] text-[13px] text-ink-2 tabular-nums"
            >
              {place ? (
                <>
                  <div className="flex justify-between gap-3 px-1.5">
                    <span>
                      {t("reader.page", { page: place.page, pageCount: place.pageCount })}
                    </span>
                    <span>
                      {t("reader.percentOfBook", { percent: percent.format(place.fraction) })}
                    </span>
                  </div>
                  {chapter ? (
                    <input
                      type="range"
                      min={1}
                      max={chapter.pageCount}
                      value={scrubbedTo ?? chapter.page}
                      aria-label={t("reader.pageInChapter")}
                      aria-valuetext={t("reader.chapterPage", {
                        page: scrubbedTo ?? chapter.page,
                        pageCount: chapter.pageCount,
                      })}
                      className="m-0 h-8 w-full cursor-pointer accent-reader-accent"
                      onChange={(event) => scrubTo(event.currentTarget.valueAsNumber)}
                    />
                  ) : null}
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      className={cn(FOOTER_TURN, "-ml-1 pr-3.5 pl-2")}
                      onClick={prev}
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
                        strokeLinejoin="round"
                      >
                        <path d="M15 5l-7 7 7 7" />
                      </svg>
                      {t("reader.previousShort")}
                    </button>
                    {chapter ? (
                      <span>
                        {t("reader.chapterPage", {
                          page: scrubbedTo ?? chapter.page,
                          pageCount: chapter.pageCount,
                        })}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      disabled={atEnd}
                      className={cn(FOOTER_TURN, "-mr-1 pr-2 pl-3.5")}
                      onClick={next}
                    >
                      {t("reader.nextShort")}
                      <svg
                        aria-hidden="true"
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M9 5l7 7-7 7" />
                      </svg>
                    </button>
                  </div>
                </>
              ) : null}
            </footer>
          </div>
          {sheet === "contents" ? (
            <PhoneContentsSheet
              id="contents"
              book={reading.book}
              chapters={reading.chapters}
              currentChapter={chapter?.number ?? null}
              bookmarks={bookmarks}
              chapterOf={chapterOf}
              onGoToChapter={goToChapter}
              onGoToBookmark={goTo}
              onClose={closeSheet}
            />
          ) : null}
          {sheet === "text-and-theme" ? textAndThemeSheet("phone") : null}
        </>
      ) : (
        <>
          {/* Outside the top bar, so hiding the chrome leaves the bottom sheet up. */}
          {!wide && sheet === "text-and-theme" ? textAndThemeSheet("bottom") : null}
          <footer
            hidden={!chromeShown}
            inert={searching}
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
                <span>
                  {t("reader.percentOfBook", { percent: percent.format(place.fraction) })}
                </span>
              </>
            ) : null}
          </footer>
        </>
      )}
      {noteSheet}
      <Toast
        className={cn(
          "pointer-events-none absolute inset-x-0 z-30 flex justify-center px-4",
          !phone ? "bottom-20" : chromeShown ? "bottom-44" : "bottom-16",
        )}
      >
        {toast}
      </Toast>
      {phone && !place ? <PhoneLayingOut reading={reading} /> : null}
      {offScreen}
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

/** The phone footer's Previous and Next. */
const FOOTER_TURN =
  "flex h-11 items-center gap-1 rounded-full text-[15px] font-semibold text-ink hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

/**
 * StateBookOpening: the phone's opening state, over the whole screen while the
 * Book's pages are laid out. Its cover tilted, the Book it is opening, where it
 * opens, and a bar; the way back stays at the top.
 */
function PhoneLayingOut({ reading }: { reading: ReadingBook }) {
  const { chapter, page } = reading.opening;
  const { pageCount } = reading;
  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-reader-page text-ink">
      <div className="flex shrink-0 px-2 pt-[calc(env(safe-area-inset-top)+4px)]">
        <Link to="/library" aria-label={t("reader.library")} className={CHROME_BUTTON}>
          <svg
            aria-hidden="true"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </Link>
      </div>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-9 pb-20 text-center">
        <div aria-hidden="true" className="w-[min(150px,36vw)] -rotate-4">
          <Cover book={reading.book} />
        </div>
        <h1 className="m-0 mt-10 max-w-full min-w-0 font-display text-[30px] leading-[1.1] font-extrabold tracking-[-0.02em] break-words">
          {t("reader.openingTitle", { title: reading.book.title })}
        </h1>
        <p className="m-0 mt-2.5 text-base leading-[1.45] text-ink-2 tabular-nums">
          {chapter === null
            ? t("reader.page", { page, pageCount })
            : t("reader.openingChapterPageOf", { chapter, page, pageCount })}
        </p>
        <IndeterminateBar labelledBy="laying-out" className="mt-7 w-[220px]" />
        <p id="laying-out" className="m-0 mt-2.5 text-sm text-ink-2">
          {t("reader.layingOut")}
        </p>
      </div>
    </div>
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

/** Highlights as the Book draws them: in drawing order, each in its colour's fill. */
function toDrawn(highlights: readonly Highlight[]): DrawnHighlight[] {
  return highlights.map((highlight) => ({
    ...highlight,
    fill: HIGHLIGHT_LOOK[highlight.colour].fill,
  }));
}
