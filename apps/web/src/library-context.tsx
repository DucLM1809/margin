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

interface LibraryState {
  library: Library;
  books: Book[];
  /** Import files, then refresh the shelf with whatever was added. */
  importFiles: (files: readonly File[]) => Promise<ImportOutcome[]>;
}

const LibraryContext = createContext<LibraryState | null>(null);

/** Opens the Library once; shows the splash until it has loaded. */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState<{ library: Library; books: Book[] } | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let library: Library | undefined;
    let cancelled = false;
    openLibrary()
      .then(async (result) => {
        if (cancelled) return result.close();
        library = result;
        const books = await result.books();
        if (!cancelled) setOpened({ library: result, books });
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason : new Error(String(reason)));
      });
    return () => {
      cancelled = true;
      library?.close();
    };
  }, []);

  const importFiles = useCallback(
    async (files: readonly File[]) => {
      if (!opened) throw new Error("The library is not open yet");
      const outcomes = await opened.library.import(files);
      const books = await opened.library.books();
      setOpened((current) => (current ? { ...current, books } : current));
      return outcomes;
    },
    [opened],
  );

  const state = useMemo(() => (opened ? { ...opened, importFiles } : null), [opened, importFiles]);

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
