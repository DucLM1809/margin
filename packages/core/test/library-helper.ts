import { afterEach, vi } from "vitest";
import {
  openLibrary,
  type Book,
  type EpubReading,
  type Library,
  type OpenLibraryOptions,
} from "../src/index";

const opened = new Map<string, Library[]>();

/**
 * A Library on its own empty database and OPFS directory, destroyed after the
 * test. Passing the name of one already opened reopens that library.
 */
export async function freshLibrary(
  name = `test-${crypto.randomUUID()}`,
  options: Omit<OpenLibraryOptions, "name"> = {},
): Promise<Library> {
  const library = await openLibrary({ ...options, name });
  opened.set(name, [...(opened.get(name) ?? []), library]);
  return library;
}

afterEach(async () => {
  const libraries = [...opened.values()];
  opened.clear();
  await Promise.all(
    libraries.map(async (instances) => {
      instances.forEach((library) => library.close());
      await instances.at(-1)?.destroy();
    }),
  );
  vi.restoreAllMocks();
});

/** Import one file that must succeed, and return its Book. */
export async function importOne(library: Library, file: File): Promise<Book> {
  const [outcome] = await library.import([file]);
  if (outcome?.status !== "added") throw new Error(`Import failed: ${JSON.stringify(outcome)}`);
  return outcome.book;
}

/** Open an EPUB Book that must open, and return what the reader gets. */
export async function openOne(library: Library, bookId: string): Promise<EpubReading> {
  const outcome = await library.open(bookId);
  if (outcome.status !== "opened") throw new Error(`Open failed: ${JSON.stringify(outcome)}`);
  if (outcome.reading.kind !== "epub") throw new Error("Not an EPUB Book");
  return outcome.reading;
}
