import {
  openLibrary,
  type Book,
  type ImportOutcome,
  type Library,
  type QueuedImport,
  type ReadingSettings,
} from "@margin/core";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Splash } from "./views/splash";

/** What the library view shows. */
interface Shelf {
  books: Book[];
  /** Books opened on this Device, the last opened first. */
  recent: Book[];
}

/** Which Book to make a favorite or stop being one, as the Library takes it. */
type FavoriteChange = Parameters<Library["setFavorite"]>[0];

interface LibraryState extends Shelf {
  library: Library;
  /**
   * Queue files for import. The import queue outlives every view, and each
   * Book joins the shelf as soon as its file is added.
   */
  importFiles: (files: readonly File[]) => Promise<ImportOutcome[]>;
  /** The import queue: every file of the current list of imports, in order. */
  imports: readonly QueuedImport[];
  /** Take a failed file off the import queue. */
  dismissImport: (importId: string) => void;
  /** Read the shelf again, after reading has changed Book status or progress. */
  refresh: () => Promise<void>;
  /** Make a Book a favorite or stop it being one; the shelf shows it once saved. */
  setFavorite: (change: FavoriteChange) => void;
  /** The user's one set of Reading settings, for every Book. */
  readingSettings: ReadingSettings;
  /** Apply new Reading settings at once, and save them. */
  changeReadingSettings: (settings: ReadingSettings) => void;
  /** Whether this launch owes the reader the welcome: the install's first, until it is shown. */
  needsWelcome: boolean;
  /** Record that the welcome has been shown, so later launches go straight to the library. */
  markWelcomed: () => void;
}

async function readShelf(library: Library): Promise<Shelf> {
  const [books, recent] = await Promise.all([library.books(), library.recent()]);
  return { books, recent };
}

const LibraryContext = createContext<LibraryState | null>(null);

/** Opens the Library once; shows the splash until it has loaded. */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState<
    ({ library: Library; readingSettings: ReadingSettings; needsWelcome: boolean } & Shelf) | null
  >(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let library: Library | undefined;
    let cancelled = false;
    openLibrary()
      .then(async (result) => {
        if (cancelled) return result.close();
        library = result;
        const [shelf, readingSettings, needsWelcome] = await Promise.all([
          readShelf(result),
          result.readingSettings(),
          result.needsWelcome(),
        ]);
        if (!cancelled) setOpened({ library: result, readingSettings, needsWelcome, ...shelf });
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason : new Error(String(reason)));
      });
    return () => {
      cancelled = true;
      library?.close();
    };
  }, []);

  const openedLibrary = opened?.library;
  const [imports, setImports] = useState<readonly QueuedImport[]>([]);

  const refresh = useCallback(async () => {
    if (!openedLibrary) throw new Error("The library is not open yet");
    const shelf = await readShelf(openedLibrary);
    setOpened((current) => (current ? { ...current, ...shelf } : current));
  }, [openedLibrary]);

  // Follow the import queue, and read the shelf again each time a Book is added.
  useEffect(() => {
    if (!openedLibrary) return;
    let added = new Set<string>();
    return openedLibrary.onImportsChange((queue) => {
      setImports(queue);
      const now = new Set(queue.flatMap((item) => (item.status === "added" ? [item.id] : [])));
      const grew = [...now].some((id) => !added.has(id));
      added = now;
      if (grew) void refresh().catch(() => {});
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

  const changeReadingSettings = useCallback(
    (readingSettings: ReadingSettings) => {
      if (!openedLibrary) throw new Error("The library is not open yet");
      setOpened((current) => (current ? { ...current, readingSettings } : current));
      // Not waited for: the library saves in order, so the last change wins.
      void openedLibrary.saveReadingSettings(readingSettings).catch(() => {});
    },
    [openedLibrary],
  );

  const markWelcomed = useCallback(() => {
    if (!openedLibrary) throw new Error("The library is not open yet");
    setOpened((current) => (current ? { ...current, needsWelcome: false } : current));
    // Not waited for: at worst a failed save shows the welcome once more.
    void openedLibrary.markWelcomed().catch(() => {});
  }, [openedLibrary]);

  const state = useMemo(
    () =>
      opened
        ? {
            ...opened,
            imports,
            importFiles,
            dismissImport,
            refresh,
            setFavorite,
            changeReadingSettings,
            markWelcomed,
          }
        : null,
    [
      opened,
      imports,
      importFiles,
      dismissImport,
      refresh,
      setFavorite,
      changeReadingSettings,
      markWelcomed,
    ],
  );

  // The library error state arrives with its own ticket; until then fail loudly.
  if (error) throw error;
  if (!state) return <Splash />;
  return <LibraryContext value={state}>{children}</LibraryContext>;
}

export function useLibrary(): LibraryState {
  const state = use(LibraryContext);
  if (!state) throw new Error("useLibrary must be used inside LibraryProvider");
  return state;
}
