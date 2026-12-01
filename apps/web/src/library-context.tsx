import { openLibrary, type Book, type ImportOutcome, type Library } from "@margin/core";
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
}

async function readShelf(library: Library): Promise<Shelf> {
  const [books, recent] = await Promise.all([library.books(), library.recent()]);
  return { books, recent };
}

const LibraryContext = createContext<LibraryState | null>(null);

/** Opens the Library once; shows the splash until it has loaded. */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState<({ library: Library } & Shelf) | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let library: Library | undefined;
    let cancelled = false;
    openLibrary()
      .then(async (result) => {
        if (cancelled) return result.close();
        library = result;
        const shelf = await readShelf(result);
        if (!cancelled) setOpened({ library: result, ...shelf });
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

  const state = useMemo(
    () => (opened ? { ...opened, importFiles, refresh } : null),
    [opened, importFiles, refresh],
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
