import { describe, expect, it } from "vitest";
import type { Library } from "../src/index";
import { buildEpub, cfiAt, text } from "./epub-builder";
import { freshLibrary, importOne, openOne } from "./library-helper";

// Three chapters: "One" fills Pages 1–3, "Two" Pages 4–5, "Three" Pages 6–7.
const THREE_CHAPTERS = {
  title: "Three Chapters",
  chapters: [
    { title: "One", body: `<p>${text(3 * 1024)}</p>` },
    { title: "Two", body: `<p>${text(2 * 1024)}</p>` },
    { title: "Three", body: `<p>${text(1024 + 100)}</p>` },
  ],
};

const START = { spine: 0, offset: 0 };
const NEXT = { spine: 0, offset: 1200 };
const LAST = { spine: 2, offset: 1100 };

describe("Reading position", () => {
  it("is none for a Book never read", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));

    expect((await openOne(library, book.id)).position).toBeNull();
  });

  it("reopens at the Reading position last recorded", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await openOne(library, book.id);
    const cfi = cfiAt({ spine: 1, offset: 1500 });

    await library.recordPosition({ bookId: book.id, kind: "epub", cfi, cause: "page-turn" });

    expect((await openOne(library, book.id)).position).toBe(cfi);
  });

  it("is not moved by laying the Book out again, so reopening never drifts back", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    const cfi = cfiAt({ spine: 1, offset: 1500 });
    await library.recordPosition({ bookId: book.id, kind: "epub", cfi, cause: "page-turn" });

    // Reopened in a smaller window: the Screen holding the position starts earlier.
    await openOne(library, book.id);
    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 1200 }),
      cause: "layout",
    });

    expect((await openOne(library, book.id)).position).toBe(cfi);
  });

  it("is the opening Screen once a Book is first laid out", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await openOne(library, book.id);

    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt(START),
      cause: "layout",
    });

    expect((await openOne(library, book.id)).position).toBe(cfiAt(START));
  });
});

describe("where a Book opens", () => {
  it("is Page 1 of the first chapter for a Book never read", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));

    expect((await openOne(library, book.id)).opening).toEqual({ chapter: 1, page: 1, fraction: 0 });
  });

  it("is the chapter and Page of the Reading position", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt(LAST),
      cause: "page-turn",
    });

    expect((await openOne(library, book.id)).opening).toEqual({ chapter: 3, page: 7, fraction: 1 });
  });
});

describe("Book status", () => {
  const statusOf = async (library: Library, bookId: string) =>
    (await library.books()).find((book) => book.id === bookId)?.status;

  it("stays New when the Book is opened and closed without a Page turn", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await openOne(library, book.id);

    // The opening Screen, laid out and then laid out again at another size.
    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt(START),
      cause: "layout",
    });
    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt(START),
      cause: "layout",
    });

    expect(await statusOf(library, book.id)).toBe("NEW");
  });

  it("becomes Reading on the first Page turn past the opening Screen", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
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

    expect(await statusOf(library, book.id)).toBe("READING");
  });

  it("becomes Finished when marked as finished", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await openOne(library, book.id);
    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt(LAST),
      cause: "page-turn",
    });

    await library.markFinished(book.id);

    expect(await statusOf(library, book.id)).toBe("FINISHED");
  });

  it("stays Finished when the Book is opened again without a Page turn", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt(LAST),
      cause: "page-turn",
    });
    await library.markFinished(book.id);

    await openOne(library, book.id);
    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt(LAST),
      cause: "layout",
    });

    expect(await statusOf(library, book.id)).toBe("FINISHED");
  });

  it("goes back to Reading when a Finished Book is read further", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt(LAST),
      cause: "page-turn",
    });
    await library.markFinished(book.id);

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

    expect(await statusOf(library, book.id)).toBe("READING");
  });
});

describe("progress through a Book", () => {
  const progressOf = async (library: Library, bookId: string) =>
    (await library.books()).find((book) => book.id === bookId)?.progress;

  it("is none before the Book is first read", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));

    expect(book.progress).toBeNull();
    expect(await progressOf(library, book.id)).toBeNull();
  });

  it("gives the chapter, Page and share of the Book at the Reading position", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));

    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 1500 }),
      cause: "page-turn",
    });

    expect(await progressOf(library, book.id)).toEqual({ chapter: 2, page: 5, fraction: 4 / 6 });
  });
});

describe("recent Books", () => {
  const titlesOf = (books: { title: string }[]) => books.map((book) => book.title);

  it("are none before any Book is opened", async () => {
    const library = await freshLibrary();
    await importOne(library, buildEpub({ ...THREE_CHAPTERS, title: "Unopened" }));

    expect(await library.recent()).toEqual([]);
  });

  it("are the Books opened, the last opened first", async () => {
    const library = await freshLibrary();
    const first = await importOne(library, buildEpub({ ...THREE_CHAPTERS, title: "First" }));
    const second = await importOne(library, buildEpub({ ...THREE_CHAPTERS, title: "Second" }));
    await importOne(library, buildEpub({ ...THREE_CHAPTERS, title: "Unopened" }));

    await openOne(library, first.id);
    await openOne(library, second.id);
    expect(titlesOf(await library.recent())).toEqual(["Second", "First"]);

    await openOne(library, first.id);
    expect(titlesOf(await library.recent())).toEqual(["First", "Second"]);
  });

  it("carry their Book status and progress", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await openOne(library, book.id);

    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt(NEXT),
      cause: "page-turn",
    });

    expect(await library.recent()).toMatchObject([
      { id: book.id, status: "READING", progress: { chapter: 1, page: 2 } },
    ]);
  });
});

describe("what the library shows", () => {
  it("includes a position recorded but not yet waited for", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await openOne(library, book.id);

    // The reader doesn't wait for its writes; leaving it must still show them.
    void library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt(NEXT),
      cause: "page-turn",
    });
    void library.markFinished(book.id);

    expect(await library.books()).toMatchObject([{ status: "FINISHED", progress: { page: 2 } }]);
    expect(await library.recent()).toMatchObject([{ status: "FINISHED", progress: { page: 2 } }]);
  });
});
