import {
  changedReadingSettings,
  openLibrary,
  type AccountState,
  type Book,
  type ImportOutcome,
  type Library,
  type QueuedImport,
  type ReadingSettings,
  type SyncStatus,
} from "@margin/core";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Splash } from "./views/splash";

/** What the library view shows. */
interface Shelf {
  /** The Books on this Device. */
  books: Book[];
  /** Books opened on this Device, the last opened first. */
  recent: Book[];
  /** Books Not on this Device that another Device of the Account holds. */
  onOtherDevices: Book[];
}

/** A load of the library that failed, and the way to try it again. */
export interface LoadFailure {
  /** Whether a new attempt is under way. */
  retrying: boolean;
  /** Try loading again; the failure stays, with `retrying`, until it is settled. */
  retry: () => void;
}

/** The Books, as far as they have loaded. */
export type ShelfLoad =
  | { status: "loading" }
  | { status: "failed"; failure: LoadFailure }
  | ({ status: "loaded" } & Shelf);

/** How opening the library went. While it is still opening, the splash shows instead. */
export type LibraryLoad =
  { status: "failed"; failure: LoadFailure } | { status: "open"; state: LibraryState };

/** Which Book to make a favorite or stop being one, as the Library takes it. */
type FavoriteChange = Parameters<Library["setFavorite"]>[0];

export interface LibraryState {
  library: Library;
  /** The Books, read by `refresh` (the library view asks for it each time it shows). */
  shelf: ShelfLoad;
  /**
   * Queue files for import. The import queue outlives every view, and each
   * Book joins the shelf as soon as its file is added.
   */
  importFiles: (files: readonly File[]) => Promise<ImportOutcome[]>;
  /** The import queue: every file of the current list of imports, in order. */
  imports: readonly QueuedImport[];
  /** Take a failed file off the import queue. */
  dismissImport: (importId: string) => void;
  /**
   * Read the shelf again, after reading has changed Book status or progress. A
   * failure leaves Books already shown in place.
   */
  refresh: () => Promise<void>;
  /** Make a Book a favorite or stop it being one; the shelf shows it once saved. */
  setFavorite: (change: FavoriteChange) => void;
  /** The user's one set of Reading settings, for every Book. */
  readingSettings: ReadingSettings;
  /** Apply new Reading settings at once, and save them. */
  changeReadingSettings: (settings: ReadingSettings) => void;
  /** Whether this launch owes the reader the welcome: the first on this Device, until it is shown. */
  needsWelcome: boolean;
  /** Record that the welcome has been shown, so later launches go straight to the library. */
  markWelcomed: () => void;
  /** Whether this Device is signed in to an Account, kept up to date. */
  account: AccountState;
  /** What Sync is doing on this Device, kept up to date. */
  syncStatus: SyncStatus;
}

async function readShelf(library: Library): Promise<Shelf> {
  const [books, recent, onOtherDevices] = await Promise.all([
    library.books(),
    library.recent(),
    library.booksOnOtherDevices(),
  ]);
  return { books, recent, onOtherDevices };
}

/** The parts of the state that come from opening the library. */
type Opened = Pick<LibraryState, "library" | "readingSettings" | "needsWelcome">;

/** A load that failed; `retrying` while a new attempt is under way. */
type Failed = { status: "failed"; retrying: boolean };

type Opening = { status: "opening" } | Failed | (Opened & { status: "open" });

type ShelfRead = { status: "loading" } | Failed | (Shelf & { status: "loaded" });

/** A failed load, marked as being tried again; any other state as it is. */
function markRetrying<T extends { status: string }>(current: T | Failed): T | Failed {
  return current.status === "failed" ? { status: "failed", retrying: true } : current;
}

/** A failed load and the way to try it again, as the views take it. */
function failureOf({ failed, retry }: { failed: Failed; retry: () => void }): LoadFailure {
  return { retrying: failed.retrying, retry };
}

const LibraryContext = createContext<LibraryLoad | null>(null);

/**
 * Opens the Library, showing the splash until it has, then reads the shelf.
 * Either can fail; the views show the failure with a way to try again.
 */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const [opening, setOpening] = useState<Opening>({ status: "opening" });
  // Each attempt to open the library; trying again starts a new one.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let library: Library | undefined;
    let cancelled = false;
    openLibrary()
      .then(async (result) => {
        if (cancelled) return result.close();
        library = result;
        const [readingSettings, needsWelcome] = await Promise.all([
          result.readingSettings(),
          result.needsWelcome(),
        ]);
        if (!cancelled)
          setOpening({ status: "open", library: result, readingSettings, needsWelcome });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        reportError(error);
        setOpening({ status: "failed", retrying: false });
      });
    return () => {
      cancelled = true;
      library?.close();
    };
  }, [attempt]);

  const retryOpening = useCallback(() => {
    setOpening(markRetrying);
    setAttempt((count) => count + 1);
  }, []);

  const openedLibrary = opening.status === "open" ? opening.library : undefined;
  const [shelf, setShelf] = useState<ShelfRead>({ status: "loading" });
  const [imports, setImports] = useState<readonly QueuedImport[]>([]);

  const refresh = useMemo(() => {
    // Numbers each read of the shelf; only the latest one started may settle it.
    let latestRead = 0;
    return async () => {
      if (!openedLibrary) throw new Error("The library is not open yet");
      const read = ++latestRead;
      // Any read after a failure is a retry, and shows its progress.
      setShelf(markRetrying);
      try {
        const shelf = await readShelf(openedLibrary);
        if (read === latestRead) setShelf({ status: "loaded", ...shelf });
      } catch (error) {
        // Books already shown stay; a shelf never read says it failed.
        if (read === latestRead) {
          setShelf((current) =>
            current.status === "loaded" ? current : { status: "failed", retrying: false },
          );
        }
        throw error;
      }
    };
  }, [openedLibrary]);

  const retryShelf = useCallback(() => {
    void refresh().catch((error: unknown) => reportError(error));
  }, [refresh]);

  // Follow the import queue, and read the shelf again each time a Book is added.
  useEffect(() => {
    if (!openedLibrary) return;
    let added = new Set<string>();
    return openedLibrary.onImportsChange((queue) => {
      setImports(queue);
      const now = new Set(queue.flatMap((item) => (item.status === "added" ? [item.id] : [])));
      const grew = [...now].some((id) => !added.has(id));
      added = now;
      if (grew) void refresh().catch((error: unknown) => reportError(error));
    });
  }, [openedLibrary, refresh]);

  // Read the shelf again when Sync brings a Book, a change to one, or a
  // Reading position from another Device.
  useEffect(() => {
    if (!openedLibrary) return;
    return openedLibrary.onSyncedChanges(() => {
      void refresh().catch((error: unknown) => reportError(error));
    });
  }, [openedLibrary, refresh]);

  const importFiles = useCallback(
    (files: readonly File[]) => {
      if (!openedLibrary) throw new Error("The library is not open yet");
      return openedLibrary.import(files);
    },
    [openedLibrary],
  );

  const dismissImport = useCallback(
    (importId: string) => {
      if (!openedLibrary) throw new Error("The library is not open yet");
      openedLibrary.dismissImport(importId);
    },
    [openedLibrary],
  );

  const setFavorite = useCallback(
    (change: FavoriteChange) => {
      if (!openedLibrary) throw new Error("The library is not open yet");
      // Shown once saved (a few milliseconds), so a heart never claims a
      // favorite that a failed save or a reload would lose. A failed save
      // leaves the heart as it was and is reported as an uncaught error.
      void openedLibrary
        .setFavorite(change)
        .then(refresh)
        .catch((error: unknown) => reportError(error));
    },
    [openedLibrary, refresh],
  );

  // Apply the theme, typeface or page-turn style chosen on another Device as
  // Sync brings it: every open view follows these settings.
  useEffect(() => {
    if (!openedLibrary) return;
    return openedLibrary.onSyncedChanges((changes) => {
      if (!changes.some((change) => change.kind === "reading-settings")) return;
      void openedLibrary
        .readingSettings()
        .then(({ theme, typeface, pageTurn }) => {
          // Only the shared ones: a text size changed here meanwhile stays.
          setOpening((current) =>
            current.status === "open"
              ? {
                  ...current,
                  readingSettings: { ...current.readingSettings, theme, typeface, pageTurn },
                }
              : current,
          );
        })
        .catch((error: unknown) => reportError(error));
    });
  }, [openedLibrary]);

  const shownSettings = opening.status === "open" ? opening.readingSettings : undefined;
  const changeReadingSettings = useCallback(
    (readingSettings: ReadingSettings) => {
      if (!openedLibrary || !shownSettings) throw new Error("The library is not open yet");
      // Only what the reader changed: the controls may still show a setting
      // Sync has just replaced, which must not be saved over the newer one.
      const change = changedReadingSettings({ from: shownSettings, to: readingSettings });
      setOpening((current) =>
        current.status === "open"
          ? { ...current, readingSettings: { ...current.readingSettings, ...change } }
          : current,
      );
      // Not waited for: the library saves in order, so the last change wins.
      void openedLibrary.saveReadingSettings(change).catch(() => {});
    },
    [openedLibrary, shownSettings],
  );

  const markWelcomed = useCallback(() => {
    if (!openedLibrary) throw new Error("The library is not open yet");
    setOpening((current) =>
      current.status === "open" ? { ...current, needsWelcome: false } : current,
    );
    // Not waited for: at worst a failed save shows the welcome once more.
    void openedLibrary.markWelcomed().catch(() => {});
  }, [openedLibrary]);

  const account = useAccount(openedLibrary);
  const syncStatus = useSyncStatus(openedLibrary);

  const shelfLoad = useMemo((): ShelfLoad => {
    switch (shelf.status) {
      case "loading":
      case "loaded":
        return shelf;
      case "failed":
        return { status: "failed", failure: failureOf({ failed: shelf, retry: retryShelf }) };
      default: {
        const _exhaustive: never = shelf;
        return _exhaustive;
      }
    }
  }, [shelf, retryShelf]);

  const load = useMemo((): LibraryLoad | null => {
    switch (opening.status) {
      case "opening":
        return null;
      case "failed":
        return { status: "failed", failure: failureOf({ failed: opening, retry: retryOpening }) };
      case "open":
        return {
          status: "open",
          state: {
            library: opening.library,
            readingSettings: opening.readingSettings,
            needsWelcome: opening.needsWelcome,
            shelf: shelfLoad,
            imports,
            importFiles,
            dismissImport,
            refresh,
            setFavorite,
            changeReadingSettings,
            markWelcomed,
            account,
            syncStatus,
          },
        };
      default: {
        const _exhaustive: never = opening;
        return _exhaustive;
      }
    }
  }, [
    opening,
    retryOpening,
    shelfLoad,
    imports,
    importFiles,
    dismissImport,
    refresh,
    setFavorite,
    changeReadingSettings,
    markWelcomed,
    account,
    syncStatus,
  ]);

  if (!load) return <Splash />;
  return <LibraryContext value={load}>{children}</LibraryContext>;
}

const SIGNED_OUT: AccountState = { status: "signed-out" };

/** The open library's Account state, kept up to date; signed out until it opens. */
function useAccount(library: Library | undefined): AccountState {
  const subscribe = useCallback(
    (onChange: () => void) => library?.onAccountChange(onChange) ?? (() => {}),
    [library],
  );
  return useSyncExternalStore(subscribe, () => library?.account() ?? SIGNED_OUT);
}

const SYNC_SIGNED_OUT: SyncStatus = { kind: "signed-out" };

/** The open library's Sync status, kept up to date; signed out until it opens. */
function useSyncStatus(library: Library | undefined): SyncStatus {
  const subscribe = useCallback(
    (onChange: () => void) => library?.onSyncStatusChange(onChange) ?? (() => {}),
    [library],
  );
  return useSyncExternalStore(subscribe, () => library?.syncStatus() ?? SYNC_SIGNED_OUT);
}

/** Whether the library opened or failed to; for views that show the failure. */
export function useLibraryLoad(): LibraryLoad {
  const load = use(LibraryContext);
  if (!load) throw new Error("useLibraryLoad must be used inside LibraryProvider");
  return load;
}

/** The open library. Only for views shown once it has opened (see `useLibraryLoad`). */
export function useLibrary(): LibraryState {
  const load = useLibraryLoad();
  if (load.status !== "open") throw new Error("The library failed to open");
  return load.state;
}
