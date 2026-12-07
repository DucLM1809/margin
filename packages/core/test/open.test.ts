import { describe, expect, it } from "vitest";
import { bookFileKey, FileStore } from "../src/storage";
import { buildEpub, cfiAt, text } from "./epub-builder";
import { fixture } from "./fixtures";
import { freshLibrary, importOne, openOne } from "./library-helper";

// Three chapters: "One" fills Pages 1–3 exactly, "Two" starts Page 4 and fills
// Pages 4–5, "Three" starts Page 6 and ends partway through Page 7.
const THREE_CHAPTERS = {
  title: "Three Chapters",
  chapters: [
    { title: "One", body: `<p>${text(3 * 1024)}</p>` },
    { title: "Two", body: `<p>${text(2 * 1024)}</p>` },
    { title: "Three", body: `<p>${text(1024 + 100)}</p>` },
  ],
};

describe("opening a Book", () => {
  it("hands the reader the Book, its file and its contents", async () => {
    const library = await freshLibrary();
    const file = await fixture("h-g-wells_the-time-machine.epub");
    const book = await importOne(library, file);

    const reading = await openOne(library, book.id);

    expect(reading.book).toEqual(book);
    expect(reading.file.size).toBe(file.size);
    expect(new Uint8Array(await reading.file.arrayBuffer())).toEqual(
      new Uint8Array(await file.arrayBuffer()),
    );
    expect(reading.chapters).toHaveLength(book.chapterCount);
  });

  it("fails with not-found for a Book that isn't in the library", async () => {
    const library = await freshLibrary();

    expect(await library.open("no-such-book")).toEqual({ status: "failed", reason: "not-found" });
  });

  it("fails with missing-file, naming the Book, when its file is gone from this Device", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const book = await importOne(library, await fixture("h-g-wells_the-time-machine.epub"));
    await (await FileStore.open(name)).delete(bookFileKey(book.contentHash));

    expect(await library.open(book.id)).toEqual({
      status: "failed",
      reason: "missing-file",
      book,
    });
  });
});

describe("where a Screen is in its Book", () => {
  it("names the Page holding the Screen's first character", async () => {
    const library = await freshLibrary();
    const reading = await openOne(
      library,
      (await importOne(library, buildEpub(THREE_CHAPTERS))).id,
    );

    const pageAt = (at: { spine: number; offset: number }) => reading.locate(cfiAt(at)).page;

    expect(pageAt({ spine: 0, offset: 0 })).toBe(1);
    expect(pageAt({ spine: 0, offset: 1023 })).toBe(1);
    expect(pageAt({ spine: 0, offset: 1024 })).toBe(2);
    expect(pageAt({ spine: 0, offset: 3071 })).toBe(3);
    // Pages run on across chapters: chapter Two's first character is the Book's 3,073rd.
    expect(pageAt({ spine: 1, offset: 0 })).toBe(4);
    expect(pageAt({ spine: 1, offset: 1500 })).toBe(5);
    expect(pageAt({ spine: 2, offset: 1100 })).toBe(7);
  });

  it("counts the Book's Pages, the chapter's Pages and the share of the Book read", async () => {
    const library = await freshLibrary();
    const reading = await openOne(
      library,
      (await importOne(library, buildEpub(THREE_CHAPTERS))).id,
    );

    expect(reading.locate(cfiAt({ spine: 0, offset: 0 }))).toEqual({
      page: 1,
      pageCount: 7,
      chapter: { number: 1, title: "One", page: 1, pageCount: 3 },
      fraction: 0,
    });
    expect(reading.locate(cfiAt({ spine: 1, offset: 1500 }))).toEqual({
      page: 5,
      pageCount: 7,
      chapter: { number: 2, title: "Two", page: 2, pageCount: 2 },
      fraction: 4 / 6,
    });
    expect(reading.locate(cfiAt({ spine: 2, offset: 1100 }))).toEqual({
      page: 7,
      pageCount: 7,
      chapter: { number: 3, title: "Three", page: 2, pageCount: 2 },
      fraction: 1,
    });
  });

  it("counts the Book's Pages and finds where each one starts", async () => {
    const library = await freshLibrary();
    const reading = await openOne(
      library,
      (await importOne(library, buildEpub(THREE_CHAPTERS))).id,
    );

    expect(reading.pageCount).toBe(7);
    // Each Page's start is on that Page, for any Page of the Book.
    for (let page = 1; page <= 7; page++) {
      const start = reading.pageStart(page);
      expect(start).not.toBeNull();
      expect(reading.locate(start ?? "").page).toBe(page);
    }
    // Chapter Two's first Page starts where chapter Two does.
    expect(reading.locate(reading.pageStart(4) ?? "").chapter).toMatchObject({
      number: 2,
      page: 1,
    });
    // Pages outside the Book are its first or last.
    expect(reading.pageStart(0)).toBe(reading.pageStart(1));
    expect(reading.pageStart(99)).toBe(reading.pageStart(7));
  });

  it("has one Page, starting at the Book's start, for a Book with no counted text", async () => {
    const library = await freshLibrary();
    const book = buildEpub({
      chapters: [{ title: "Cover", body: `<img src="missing.png" alt=""/>` }],
    });
    const reading = await openOne(library, (await importOne(library, book)).id);

    expect(reading.pageCount).toBe(1);
    expect(reading.locate(reading.pageStart(1) ?? "").page).toBe(1);
    expect(reading.pageStart(2)).toBe(reading.pageStart(1));
  });

  it("puts a Screen that starts before the first counted character on Page 1", async () => {
    const library = await freshLibrary();
    const book = buildEpub({
      chapters: [
        { title: "Cover", body: `<img src="missing.png" alt=""/>` },
        { title: "Text", body: `<p>${text(2000)}</p>` },
      ],
    });
    const reading = await openOne(library, (await importOne(library, book)).id);

    expect(reading.locate("epubcfi(/6/2!/4/2)")).toMatchObject({ page: 1, pageCount: 2 });
  });

  it("has no chapter for a Screen before the first chapter starts", async () => {
    const library = await freshLibrary();
    const book = buildEpub({
      chapters: [
        // Front matter the contents leave out.
        { title: "Front matter", body: `<p>${text(2048)}</p>`, inContents: false },
        { title: "Story", body: `<p>${text(1024)}</p>` },
      ],
    });
    const reading = await openOne(library, (await importOne(library, book)).id);

    expect(reading.locate(cfiAt({ spine: 0, offset: 10 }))).toMatchObject({
      page: 1,
      chapter: null,
    });
    expect(reading.locate(cfiAt({ spine: 1, offset: 10 }))).toMatchObject({
      page: 3,
      chapter: { number: 1, title: "Story", page: 1, pageCount: 1 },
    });
  });
});
