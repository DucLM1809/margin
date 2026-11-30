import { openLibrary, type Book, type Library } from "@margin/core";
import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { Splash } from "./screens/splash";

interface LibraryState {
  library: Library;
  books: Book[];
}

const LibraryContext = createContext<LibraryState | null>(null);

/** Opens the Library once; shows the splash until it has loaded. */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LibraryState | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let library: Library | undefined;
    let cancelled = false;
    openLibrary()
      .then(async (opened) => {
        if (cancelled) return opened.close();
        library = opened;
        const books = await opened.books();
        if (!cancelled) setState({ library: opened, books });
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason);
      });
    return () => {
      cancelled = true;
      library?.close();
    };
  }, []);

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
