import {
  openLibrary,
  type Book,
  type ImportOutcome,
  type Library,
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

interface LibraryState extends Shelf {
  library: Library;
  /** Import files, then refresh the shelf with whatever was added. */
  importFiles: (files: readonly File[]) => Promise<ImportOutcome[]>;
  /** Read the shelf again, after reading has changed Book status or progress. */
  refresh: () => Promise<void>;
  /** The user's one set of Reading settings, for every Book. */
  readingSettings: ReadingSettings;
  /** Apply new Reading settings at once, and save them. */
  changeReadingSettings: (settings: ReadingSettings) => void;
}

async function readShelf(library: Library): Promise<Shelf> {
  const [books, recent] = await Promise.all([library.books(), library.recent()]);
  return { books, recent };
}

const LibraryContext = createContext<LibraryState | null>(null);

/** Opens the Library once; shows the splash until it has loaded. */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState<
    ({ library: Library; readingSettings: ReadingSettings } & Shelf) | null
  >(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let library: Library | undefined;
    let cancelled = false;
    openLibrary()
      .then(async (result) => {
        if (cancelled) return result.close();
        library = result;
        const [shelf, readingSettings] = await Promise.all([
          readShelf(result),
          result.readingSettings(),
        ]);
        if (!cancelled) setOpened({ library: result, readingSettings, ...shelf });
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

  const refresh = useCallback(async () => {
    if (!openedLibrary) throw new Error("The library is not open yet");
    const shelf = await readShelf(openedLibrary);
    setOpened((current) => (current ? { ...current, ...shelf } : current));
  }, [openedLibrary]);

  const importFiles = useCallback(
    async (files: readonly File[]) => {
      if (!openedLibrary) throw new Error("The library is not open yet");
      const outcomes = await openedLibrary.import(files);
      await refresh();
      return outcomes;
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

  const state = useMemo(
    () => (opened ? { ...opened, importFiles, refresh, changeReadingSettings } : null),
    [opened, importFiles, refresh, changeReadingSettings],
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
