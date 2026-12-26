import { Dexie } from "dexie";
import { describe, expect, it } from "vitest";
import { isOnScreen } from "../src/index";
import { buildEpub, cfiAt, text } from "./epub-builder";
import { fixture } from "./fixtures";
import { freshLibrary, importOne, openOne } from "./library-helper";
import { buildPdf } from "./pdf-builder";

// Three chapters: "One" fills Pages 1–3, "Two" Pages 4–5, "Three" Pages 6–7.
const THREE_CHAPTERS = {
  title: "Three Chapters",
  chapters: [
    { title: "One", body: `<p>${text(3 * 1024)}</p>` },
    { title: "Two", body: `<p>${text(2 * 1024)}</p>` },
    { title: "Three", body: `<p>${text(1024 + 100)}</p>` },
  ],
};

describe("contents", () => {
  it("gives each chapter a start the reader can open at, on its start Page", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    const reading = await openOne(library, book.id);

    const places = reading.chapters.map((chapter) => reading.locate(chapter.start));

    expect(places.map((place) => place.page)).toEqual([1, 4, 6]);
    expect(places.map((place) => place.chapter?.title)).toEqual(["One", "Two", "Three"]);
  });

  it("starts a chapter listed mid-section at its heading, not the section's start", async () => {
    const library = await freshLibrary();
    const file = buildEpub({
      title: "Fragments",
      chapters: [
        {
          title: "Whole",
          body: `<p>${text(2000)}</p><h2 id="later">Later</h2><p>b</p>`,
          sections: [{ title: "Later", id: "later" }],
        },
      ],
    });
    const book = await importOne(library, file);
    const reading = await openOne(library, book.id);

    expect(reading.chapters.map((chapter) => chapter.title)).toEqual(["Whole", "Later"]);
    const later = reading.chapters[1];
    expect(later && reading.locate(later.start).page).toBe(2);
  });

  it("gives chapters stored before they kept a start the start of their Page", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const positions = ["epubcfi(/6/2!/4/2/1:0)", "epubcfi(/6/2!/4/2/1:1024)"];
    const old = new Dexie(name);
    old.version(4).stores({
      books: "id, &contentHash, updatedAt",
      bookTexts: "bookId",
      readingPositions: "bookId",
      settings: "key",
    });
    await old.table("bookTexts").add({
      bookId: "old-book",
      chapters: [
        { title: "One", depth: 0, page: 1 },
        { title: "Two", depth: 0, page: 2 },
      ],
      positions,
    });
    old.close();

    const library = await freshLibrary(name);

    expect(await library.chapters("old-book")).toEqual([
      { title: "One", depth: 0, page: 1, start: positions[0] },
      { title: "Two", depth: 0, page: 2, start: positions[1] },
    ]);
  });
});

describe("a jump to a chapter or a Bookmark", () => {
  it("moves the Reading position, even once one is saved", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 0, offset: 1200 }),
      cause: "page-turn",
    });
    const target = cfiAt({ spine: 2, offset: 0 });

    await library.recordPosition({ bookId: book.id, kind: "epub", cfi: target, cause: "jump" });

    expect((await openOne(library, book.id)).position).toBe(target);
  });

  it("leaves a New Book New: it isn't a Page turn", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 0, offset: 0 }),
      cause: "layout",
    });

    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 2, offset: 0 }),
      cause: "jump",
    });

    expect((await library.books())[0]?.status).toBe("NEW");
  });
});

describe("Bookmarks", () => {
  it("are none for a Book never bookmarked", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));

    expect(await library.bookmarks(book.id)).toEqual([]);
  });

  it("keep the CFI, its Page and a snippet of the Screen's text", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    const cfi = cfiAt({ spine: 1, offset: 1500 });

    await library.addBookmark({
      bookId: book.id,
      kind: "epub",
      cfi,
      text: "  It was a  dark\nnight. ",
    });

    expect(await library.bookmarks(book.id)).toMatchObject([
      { bookId: book.id, kind: "epub", cfi, page: 5, snippet: "It was a dark night." },
    ]);
  });

  it("shorten a long Screen's text to a snippet that ends on a whole word", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    const words = Array.from({ length: 80 }, (_, i) => `word${i}`).join(" ");

    await library.addBookmark({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 0, offset: 0 }),
      text: words,
    });

    const [bookmark] = await library.bookmarks(book.id);
    expect(bookmark?.snippet.length).toBeLessThanOrEqual(141);
    expect(bookmark?.snippet).toMatch(/^word0 word1 .* word\d+…$/);
    expect(words.startsWith(bookmark?.snippet.slice(0, -1) ?? "x")).toBe(true);
  });

  it("are listed in Book order, whatever order they were made in", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    const late = cfiAt({ spine: 2, offset: 10 });
    const early = cfiAt({ spine: 0, offset: 2000 });
    const middle = cfiAt({ spine: 1, offset: 5 });

    for (const cfi of [late, early, middle]) {
      await library.addBookmark({ bookId: book.id, kind: "epub", cfi, text: "x" });
    }

    expect(await library.bookmarks(book.id)).toMatchObject(
      [early, middle, late].map((cfi) => ({ cfi })),
    );
  });

  it("belong to their own Book", async () => {
    const library = await freshLibrary();
    const marked = await importOne(library, buildEpub({ ...THREE_CHAPTERS, title: "Marked" }));
    const other = await importOne(library, buildEpub({ ...THREE_CHAPTERS, title: "Other" }));

    await library.addBookmark({
      bookId: marked.id,
      kind: "epub",
      cfi: cfiAt({ spine: 0, offset: 1 }),
      text: "x",
    });

    expect(await library.bookmarks(marked.id)).toHaveLength(1);
    expect(await library.bookmarks(other.id)).toEqual([]);
  });

  it("can be removed", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    const kept = cfiAt({ spine: 0, offset: 1 });
    await library.addBookmark({ bookId: book.id, kind: "epub", cfi: kept, text: "kept" });
    const removed = await library.addBookmark({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 1 }),
      text: "removed",
    });

    await library.removeBookmark(removed?.id ?? "");

    expect(await library.bookmarks(book.id)).toMatchObject([{ cfi: kept }]);
  });

  it("survive closing and reopening the library", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const first = await freshLibrary(name);
    const book = await importOne(first, buildEpub(THREE_CHAPTERS));
    const cfi = cfiAt({ spine: 2, offset: 0 });
    await first.addBookmark({ bookId: book.id, kind: "epub", cfi, text: "Three begins" });
    first.close();

    const second = await freshLibrary(name);

    expect(await second.bookmarks(book.id)).toMatchObject([
      { cfi, page: 6, snippet: "Three begins" },
    ]);
  });

  it("are not made for a Book not in the library", async () => {
    const library = await freshLibrary();

    expect(
      await library.addBookmark({
        bookId: "nope",
        kind: "epub",
        cfi: cfiAt({ spine: 0, offset: 0 }),
        text: "x",
      }),
    ).toBeNull();
    expect(await library.bookmarks("nope")).toEqual([]);
  });

  it("include one made but not yet waited for", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));

    void library.addBookmark({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 0, offset: 0 }),
      text: "x",
    });

    expect(await library.bookmarks(book.id)).toHaveLength(1);
  });
});

describe("Contents of a PDF Book", () => {
  it("come from its outline, flattened, each at the Page it points to", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, await fixture("text-with-outline.pdf"));

    expect(await library.chapters(book.id)).toEqual([
      { title: "Title page", depth: 0, page: 1 },
      { title: "Letters", depth: 0, page: 2 },
      { title: "Letter 1", depth: 1, page: 2 },
      { title: "Letter 2", depth: 1, page: 5 },
      { title: "Chapter 1", depth: 0, page: 8 },
      { title: "Chapter 2", depth: 0, page: 12 },
    ]);
  });

  it("are none without an outline", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, await fixture("text-without-outline.pdf"));

    expect(await library.chapters(book.id)).toEqual([]);
  });

  it("leave out entries that point nowhere, keeping those under them", async () => {
    const library = await freshLibrary();
    const file = buildPdf(
      [["One"], ["Two"]],
      [
        { title: "No destination", children: [{ title: "Under it", dest: "[6 0 R /Fit]" }] },
        { title: "No such name", dest: "(nowhere)" },
        { title: "No such Page", dest: "[99 0 R /Fit]" },
        { title: "Past the end", dest: "[7 /Fit]" },
        { title: "By number", dest: "[0 /Fit]" },
      ],
    );
    const book = await importOne(library, file);

    expect(await library.chapters(book.id)).toEqual([
      { title: "Under it", depth: 1, page: 2 },
      { title: "By number", depth: 0, page: 1 },
    ]);
  });
});

describe("Bookmarks in a PDF Book", () => {
  it("keep their PDF location, Page and snippet over a reopening, in Book order", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const first = await freshLibrary(name);
    const { id: bookId } = await importOne(first, await fixture("text-with-outline.pdf"));
    // A PDF's text may hold control characters, which the API refuses.
    const later = await first.addBookmark({
      bookId,
      kind: "pdf",
      page: 12,
      offset: 0,
      text: "Chapter 2\nWe were\u0000brought up  together.",
    });
    for (const { page, offset } of [
      { page: 5, offset: 30 },
      { page: 5, offset: 0 },
    ]) {
      await first.addBookmark({ bookId, kind: "pdf", page, offset, text: "" });
    }
    first.close();

    const library = await freshLibrary(name);

    const saved = await library.bookmarks(bookId);
    expect(saved).toMatchObject([
      { kind: "pdf", page: 5, offset: 0, snippet: "" },
      { kind: "pdf", page: 5, offset: 30, snippet: "" },
      {
        bookId,
        kind: "pdf",
        page: 12,
        offset: 0,
        snippet: "Chapter 2 We were brought up together.",
      },
    ]);
    expect(saved[2]).toEqual(later);
    await library.removeBookmark(later?.id ?? "");
    expect(await library.bookmarks(bookId)).toHaveLength(2);
  });

  it("never take a CFI, nor an EPUB's a PDF location", async () => {
    const library = await freshLibrary();
    const pdf = await importOne(library, await fixture("text-without-outline.pdf"));
    const epub = await importOne(library, buildEpub(THREE_CHAPTERS));

    expect(
      await library.addBookmark({
        bookId: pdf.id,
        kind: "epub",
        cfi: cfiAt({ spine: 0, offset: 0 }),
        text: "x",
      }),
    ).toBeNull();
    expect(
      await library.addBookmark({ bookId: epub.id, kind: "pdf", page: 1, offset: 0, text: "x" }),
    ).toBeNull();
    expect(await library.bookmarks(pdf.id)).toEqual([]);
    expect(await library.bookmarks(epub.id)).toEqual([]);
  });
});

describe("whether a Bookmark is on a Screen", () => {
  const screen = {
    kind: "epub",
    start: cfiAt({ spine: 1, offset: 100 }),
    end: cfiAt({ spine: 1, offset: 900 }),
  } as const;
  const isOn = (cfi: string) => isOnScreen({ at: { kind: "epub", cfi }, screen });

  it("is on the Screen from its first character up to its end", () => {
    expect(isOn(screen.start)).toBe(true);
    expect(isOn(cfiAt({ spine: 1, offset: 500 }))).toBe(true);
  });

  it("is off the Screen before its start or from its end on", () => {
    expect(isOn(cfiAt({ spine: 1, offset: 99 }))).toBe(false);
    expect(isOn(screen.end)).toBe(false);
    expect(isOn(cfiAt({ spine: 0, offset: 500 }))).toBe(false);
  });

  it("is on a PDF's Screen anywhere on its Pages, and on no EPUB's", () => {
    const spread = { kind: "pdf", first: 5, last: 6 } as const;
    const shown = (page: number) =>
      isOnScreen({ at: { kind: "pdf", page, offset: 900 }, screen: spread });

    expect([4, 5, 6, 7].map(shown)).toEqual([false, true, true, false]);
    expect(isOnScreen({ at: { kind: "epub", cfi: screen.start }, screen: spread })).toBe(false);
    expect(isOnScreen({ at: { kind: "pdf", page: 5, offset: 0 }, screen })).toBe(false);
  });
});
