import { describe, expect, it } from "vitest";
import { shelfCounts, type Book, type Library } from "../src/index";
import { bookFileKey, coverFileKey, FileStore } from "../src/storage";
import { buildEpub, cfiAt, text } from "./epub-builder";
import { fixture } from "./fixtures";
import { freshLibrary, importOne, openOne } from "./library-helper";

const TWO_CHAPTERS = {
  title: "Two Chapters",
  chapters: [
    { title: "One", body: `<p>${text(3 * 1024)}</p>` },
    { title: "Two", body: `<p>${text(2 * 1024)}</p>` },
  ],
};

const START = { spine: 0, offset: 0 };
const NEXT = { spine: 0, offset: 1200 };
const LATER = { spine: 1, offset: 500 };

/** Whether the library's file store holds a file under the key. */
async function isStored({ name, key }: { name: string; key: string }): Promise<boolean> {
  const store = await FileStore.open(name);
  return (await store.read(key, "application/octet-stream")) !== null;
}

/** Import a Book, read it past its opening Screen, Bookmark a later place and favorite it. */
async function readBook(library: Library): Promise<{ file: File; book: Book }> {
  const file = buildEpub(TWO_CHAPTERS);
  const book = await importOne(library, file);
  await openOne(library, book.id);
  await library.recordPosition({
    bookId: book.id,
    kind: "epub",
    cfi: cfiAt(START),
    cause: "layout",
  });
  await library.recordPosition({
    bookId: book.id,
    kind: "epub",
    cfi: cfiAt(NEXT),
    cause: "page-turn",
  });
  await library.addBookmark({
    bookId: book.id,
    kind: "epub",
    cfi: cfiAt(LATER),
    text: "A later place",
  });
  await library.setFavorite({ bookId: book.id, favorite: true });
  return { file, book };
}

describe("Remove", () => {
  it("takes the Book out of the library, its counts and the recent Books", async () => {
    const library = await freshLibrary();
    const { book } = await readBook(library);
    const other = await importOne(library, await fixture("h-g-wells_the-time-machine.epub"));

    await library.remove(book.id);

    expect(await library.books()).toEqual([other]);
    expect(await library.recent()).toEqual([]);
    expect(shelfCounts(await library.books())).toEqual({
      all: 1,
      reading: 0,
      new: 1,
      finished: 0,
      favorites: 0,
    });
    expect(await library.open(book.id)).toEqual({ status: "failed", reason: "not-found" });
    expect(await library.chapters(book.id)).toEqual([]);
  });

  it("deletes the Book's file and cover from storage, and no other Book's", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const book = await importOne(library, await fixture("h-g-wells_the-time-machine.epub"));
    const other = await importOne(library, await fixture("kate-chopin_the-awakening.epub"));
    expect(await isStored({ name, key: coverFileKey(book.contentHash) })).toBe(true);

    await library.remove(book.id);

    expect(await isStored({ name, key: bookFileKey(book) })).toBe(false);
    expect(await isStored({ name, key: coverFileKey(book.contentHash) })).toBe(false);
    expect(await library.cover(book.id)).toBeNull();
    expect(await isStored({ name, key: bookFileKey(other) })).toBe(true);
  });

  it("keeps the Book's Bookmarks", async () => {
    const library = await freshLibrary();
    const { book } = await readBook(library);
    const bookmarks = await library.bookmarks(book.id);

    await library.remove(book.id);

    expect(await library.bookmarks(book.id)).toEqual(bookmarks);
  });

  it("keeps the Book's record and Reading position across a restart", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const { file, book } = await readBook(library);
    const [read] = await library.books();
    await library.remove(book.id);
    library.close();

    const reopened = await freshLibrary(name);
    expect(await reopened.books()).toEqual([]);
    const [outcome] = await reopened.import([file]);

    expect(outcome).toEqual({ file: file.name, status: "added", book: read });
  });

  it("does nothing to a Book already removed, or one not in the library", async () => {
    const library = await freshLibrary();
    const { book } = await readBook(library);
    await library.remove(book.id);

    await library.remove(book.id);
    await library.remove("no-such-book");

    expect(await library.books()).toEqual([]);
  });

  it("stops a removed Book being read, bookmarked or changed", async () => {
    const library = await freshLibrary();
    const { file, book } = await readBook(library);
    const [read] = await library.books();
    await library.remove(book.id);

    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt(LATER),
      cause: "page-turn",
    });
    await library.markFinished(book.id);
    await library.setFavorite({ bookId: book.id, favorite: false });
    expect(
      await library.addBookmark({
        bookId: book.id,
        kind: "epub",
        cfi: cfiAt(START),
        text: "Too late",
      }),
    ).toBeNull();

    expect((await library.import([file]))[0]).toEqual({
      file: file.name,
      status: "added",
      book: read,
    });
  });
});

describe("importing a removed Book's file again", () => {
  it("brings back the same Book with its Reading position, Book status and Bookmarks", async () => {
    const library = await freshLibrary();
    const { file, book } = await readBook(library);
    const [read] = await library.books();
    const bookmarks = await library.bookmarks(book.id);
    await library.remove(book.id);

    const outcomes = await library.import([file]);

    expect(outcomes).toEqual([{ file: file.name, status: "added", book: read }]);
    expect(read).toMatchObject({ id: book.id, status: "READING", favorite: true });
    expect(read?.progress).not.toBeNull();
    expect(await library.books()).toEqual([read]);
    expect(await library.bookmarks(book.id)).toEqual(bookmarks);
    const reading = await openOne(library, book.id);
    expect(reading.position).toBe(cfiAt(NEXT));
  });

  it("brings back its file and cover, so it opens and shows its cover", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const file = await fixture("h-g-wells_the-time-machine.epub");
    const book = await importOne(library, file);
    await library.remove(book.id);

    await library.import([file]);

    expect(await isStored({ name, key: bookFileKey(book) })).toBe(true);
    expect(await library.cover(book.id)).not.toBeNull();
    await openOne(library, book.id);
  });

  it("brings it back from a copy with another name, as the content is the same", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, await fixture("synthetic/no-cover.epub"));
    await library.remove(book.id);
    const copy = await fixture("synthetic/no-cover-renamed-copy.epub");

    const outcomes = await library.import([copy]);

    expect(outcomes).toEqual([{ file: copy.name, status: "added", book }]);
  });

  it("reports a second import of the brought-back Book as a duplicate", async () => {
    const library = await freshLibrary();
    const file = await fixture("h-g-wells_the-time-machine.epub");
    const book = await importOne(library, file);
    await library.remove(book.id);
    await library.import([file]);

    expect(await library.import([file])).toEqual([
      { file: file.name, status: "failed", reason: "duplicate" },
    ]);
    expect(await library.books()).toEqual([book]);
  });
});
