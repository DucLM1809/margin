import { describe, expect, it } from "vitest";
import { browseShelf, continueReading, shelfCounts, type Book, type Library } from "../src/index";
import { buildEpub, cfiAt, text } from "./epub-builder";
import { freshLibrary, importOne, openOne } from "./library-helper";

/** A two-chapter Book, so a Page turn past the opening Screen is possible. */
function book(metadata: { title: string; author?: string }): File {
  return buildEpub({
    ...metadata,
    chapters: [
      { title: "One", body: `<p>${text(2 * 1024)}</p>` },
      { title: "Two", body: `<p>${text(1024)}</p>` },
    ],
  });
}

async function startReading(library: Library, bookId: string): Promise<void> {
  await library.open(bookId);
  await library.recordPosition({
    bookId,
    kind: "epub",
    cfi: cfiAt({ spine: 0, offset: 1200 }),
    cause: "page-turn",
  });
}

/**
 * Two New Books, three Reading, one Finished; favorites on one New, one
 * Reading and the Finished Book.
 */
async function mixedLibrary() {
  const library = await freshLibrary();
  const books = {
    emma: await importOne(library, book({ title: "Emma", author: "Jane Austen" })),
    persuasion: await importOne(library, book({ title: "Persuasion", author: "Jane Austen" })),
    dracula: await importOne(library, book({ title: "Dracula", author: "Bram Stoker" })),
    middlemarch: await importOne(library, book({ title: "Middlemarch", author: "George Eliot" })),
    walden: await importOne(library, book({ title: "Walden", author: "Henry David Thoreau" })),
    ulysses: await importOne(library, book({ title: "Ulysses" })),
  };
  await startReading(library, books.dracula.id);
  await startReading(library, books.middlemarch.id);
  await startReading(library, books.walden.id);
  await startReading(library, books.ulysses.id);
  await library.markFinished(books.ulysses.id);
  await library.setFavorite({ bookId: books.emma.id, favorite: true });
  await library.setFavorite({ bookId: books.dracula.id, favorite: true });
  await library.setFavorite({ bookId: books.ulysses.id, favorite: true });
  return { library, books };
}

const titles = (books: readonly Book[]) => books.map((book) => book.title);

describe("shelf counts", () => {
  it("count every Book, each Book status and the favorites", async () => {
    const { library } = await mixedLibrary();

    expect(shelfCounts(await library.books())).toEqual({
      all: 6,
      reading: 3,
      new: 2,
      finished: 1,
      favorites: 3,
    });
  });

  it("are all zero for an empty library", async () => {
    const library = await freshLibrary();

    expect(shelfCounts(await library.books())).toEqual({
      all: 0,
      reading: 0,
      new: 0,
      finished: 0,
      favorites: 0,
    });
  });

  it("go up when a Book is imported", async () => {
    const { library } = await mixedLibrary();

    await importOne(library, book({ title: "Middlemarch, Volume 2" }));

    expect(shelfCounts(await library.books())).toMatchObject({ all: 7, new: 3 });
  });

  it("follow favorites added and taken away", async () => {
    const { library, books } = await mixedLibrary();

    await library.setFavorite({ bookId: books.persuasion.id, favorite: true });
    await library.setFavorite({ bookId: books.emma.id, favorite: false });
    await library.setFavorite({ bookId: books.dracula.id, favorite: false });

    expect(shelfCounts(await library.books())).toMatchObject({ all: 6, favorites: 2 });
  });
});

describe("favorites", () => {
  it("are off for a newly imported Book", async () => {
    const library = await freshLibrary();

    const added = await importOne(library, book({ title: "Emma" }));

    expect(added.favorite).toBe(false);
  });

  it("are kept when the library is reopened", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const first = await freshLibrary(name);
    const added = await importOne(first, book({ title: "Emma" }));
    await first.setFavorite({ bookId: added.id, favorite: true });
    first.close();

    const second = await freshLibrary(name);

    expect((await second.books()).map(({ favorite }) => favorite)).toEqual([true]);
  });

  it("can be set twice without turning back off", async () => {
    const library = await freshLibrary();
    const added = await importOne(library, book({ title: "Emma" }));

    await library.setFavorite({ bookId: added.id, favorite: true });
    await library.setFavorite({ bookId: added.id, favorite: true });

    expect((await library.books())[0]?.favorite).toBe(true);
  });

  it("leave a Book's status and progress alone", async () => {
    const { library, books } = await mixedLibrary();
    const before = (await library.books()).find(({ id }) => id === books.walden.id);

    await library.setFavorite({ bookId: books.walden.id, favorite: true });

    const after = (await library.books()).find(({ id }) => id === books.walden.id);
    expect(after).toEqual({ ...before, favorite: true });
  });

  it("ignore a Book that isn't in the library", async () => {
    const library = await freshLibrary();

    await library.setFavorite({ bookId: crypto.randomUUID(), favorite: true });

    expect(await library.books()).toEqual([]);
  });
});

describe("browsing the shelf", () => {
  it("shows every Book, in library order, under All with no search", async () => {
    const { library } = await mixedLibrary();
    const books = await library.books();

    expect(browseShelf({ books, filter: "all", search: "" })).toEqual(books);
  });

  it.each([
    ["reading", ["Dracula", "Middlemarch", "Walden"]],
    ["new", ["Emma", "Persuasion"]],
    ["finished", ["Ulysses"]],
    ["favorites", ["Emma", "Dracula", "Ulysses"]],
  ] as const)("narrows to the %s filter", async (filter, expected) => {
    const { library } = await mixedLibrary();

    expect(titles(browseShelf({ books: await library.books(), filter, search: "" }))).toEqual(
      expected,
    );
  });

  it("matches a title or an author anywhere, whatever the case", async () => {
    const { library } = await mixedLibrary();
    const books = await library.books();

    expect(titles(browseShelf({ books, filter: "all", search: "AUSTEN" }))).toEqual([
      "Emma",
      "Persuasion",
    ]);
    expect(titles(browseShelf({ books, filter: "all", search: "march" }))).toEqual(["Middlemarch"]);
    expect(titles(browseShelf({ books, filter: "all", search: "th" }))).toEqual(["Walden"]);
  });

  it("ignores spaces around the search", async () => {
    const { library } = await mixedLibrary();

    expect(
      titles(browseShelf({ books: await library.books(), filter: "all", search: "  emma " })),
    ).toEqual(["Emma"]);
  });

  it("searches within the chosen filter", async () => {
    const { library } = await mixedLibrary();

    expect(
      titles(browseShelf({ books: await library.books(), filter: "favorites", search: "austen" })),
    ).toEqual(["Emma"]);
  });

  it("finds nothing when no title or author matches", async () => {
    const { library } = await mixedLibrary();

    expect(browseShelf({ books: await library.books(), filter: "all", search: "tolstoy" })).toEqual(
      [],
    );
  });

  it("finds nothing under Favorites before any favorite is set", async () => {
    const library = await freshLibrary();
    await importOne(library, book({ title: "Emma" }));

    expect(browseShelf({ books: await library.books(), filter: "favorites", search: "" })).toEqual(
      [],
    );
  });
});

describe("continue reading", () => {
  it("holds no Book before any is opened", async () => {
    const library = await freshLibrary();
    await importOne(library, book({ title: "Unopened" }));

    expect(continueReading(await library.recent())).toEqual([]);
  });

  it("is the three Books opened last that aren't Finished, the last opened first", async () => {
    const library = await freshLibrary();
    const opened = [];
    for (const title of ["One", "Two", "Three", "Four", "Five"]) {
      const imported = await importOne(library, book({ title }));
      await openOne(library, imported.id);
      opened.push(imported);
    }
    const four = opened[3];
    if (!four) throw new Error("Four was not imported");
    await library.markFinished(four.id);

    expect(titles(continueReading(await library.recent()))).toEqual(["Five", "Three", "Two"]);
  });

  it("leaves out a Book once it is Finished, whatever its place", async () => {
    const { library, books } = await mixedLibrary();

    const shown = continueReading(await library.recent());

    expect(titles(shown)).toEqual(["Walden", "Middlemarch", "Dracula"]);
    expect(shown.map((one) => one.id)).not.toContain(books.ulysses.id);
  });

  it("holds no Book when every Book opened is Finished", async () => {
    const library = await freshLibrary();
    const only = await importOne(library, book({ title: "Only" }));
    await openOne(library, only.id);
    await library.markFinished(only.id);

    expect(continueReading(await library.recent())).toEqual([]);
  });
});
