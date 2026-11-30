import type { Book } from "./book";
import { keepStorage, openDatabase, openFileStore, removeFileStore } from "./storage";

export interface Library {
  /** Every Book in the library, excluding removed ones. */
  books(): Promise<Book[]>;
  /** Close the library's storage connections. */
  close(): void;
  /** Delete this library and everything in it from this Device. */
  destroy(): Promise<void>;
}

export interface OpenLibraryOptions {
  /** Storage name; defaults to the app's library. Tests pass a unique one. */
  name?: string;
}

const DEFAULT_NAME = "margin";

export async function openLibrary(options: OpenLibraryOptions = {}): Promise<Library> {
  const name = options.name ?? DEFAULT_NAME;
  const db = openDatabase(name);
  // Not awaited: some browsers answer with a permission prompt.
  void keepStorage().catch(() => {});
  await Promise.all([db.open(), openFileStore(name)]);

  return {
    async books() {
      const records = await db.books.filter((book) => book.removedAt === null).toArray();
      return records.map(({ id, title, author }) => ({ id, title, author }));
    },
    close() {
      db.close();
    },
    async destroy() {
      await db.delete();
      await removeFileStore(name);
    },
  };
}
