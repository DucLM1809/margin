import { describe, expect, it } from "vitest";
import type { Book, Library } from "../src/index";
import { buildEpub } from "./epub-builder";
import { fixture } from "./fixtures";
import { freshLibrary } from "./library-helper";

async function importOne(library: Library, file: File): Promise<Book> {
  const [outcome] = await library.import([file]);
  if (outcome?.status !== "added") throw new Error(`Import failed: ${JSON.stringify(outcome)}`);
  return outcome.book;
}

async function openOne(library: Library, bookId: string) {
  const outcome = await library.open(bookId);
  if (outcome.status !== "opened") throw new Error(`Open failed: ${JSON.stringify(outcome)}`);
  return outcome.reading;
}

/** Text of exactly `length` characters, with no whitespace to collapse. */
const text = (length: number) => "a".repeat(length);

/**
 * CFI of the character at `offset` in the one paragraph of spine item `spine`
 * (0-based) of a Book made by buildEpub: package > spine is /6, itemref n is
 * /(2n + 2); html > body is /4, body > p is /2, p > text is /1.
 */
const cfiAt = ({ spine, offset }: { spine: number; offset: number }) =>
  `epubcfi(/6/${2 * spine + 2}!/4/2/1:${offset})`;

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
      chapter: { title: "One", page: 1, pageCount: 3 },
      fraction: 0,
    });
    expect(reading.locate(cfiAt({ spine: 1, offset: 1500 }))).toEqual({
      page: 5,
      pageCount: 7,
      chapter: { title: "Two", page: 2, pageCount: 2 },
      fraction: 4 / 6,
    });
    expect(reading.locate(cfiAt({ spine: 2, offset: 1100 }))).toEqual({
      page: 7,
      pageCount: 7,
      chapter: { title: "Three", page: 2, pageCount: 2 },
      fraction: 1,
    });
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
      chapter: { title: "Story", page: 1, pageCount: 1 },
    });
  });
});
