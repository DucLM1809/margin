import { describe, expect, it } from "vitest";
import type { Book, Library } from "../src/index";
import { buildEpub } from "./epub-builder";
import { fixture, type FixtureName } from "./fixtures";
import { freshLibrary } from "./library-helper";

async function importOne(library: Library, file: File): Promise<Book> {
  const [outcome] = await library.import([file]);
  if (outcome?.status !== "added") throw new Error(`Import failed: ${JSON.stringify(outcome)}`);
  return outcome.book;
}

/** Text of exactly `length` characters, with no whitespace to collapse. */
const text = (length: number) => "a".repeat(length);

// Title, author, language and chapter count read independently from each OPF
// and its nav/NCX; content hash from `shasum -a 256`; Page count from a separate
// count of each spine document's text under the ADR-0002 rules.
const FIXTURES: {
  name: FixtureName;
  title: string;
  author: string;
  language: string;
  chapterCount: number;
  pageCount: number;
  contentHash: string;
}[] = [
  {
    name: "arthur-conan-doyle_a-study-in-scarlet.epub",
    title: "A Study in Scarlet",
    author: "Arthur Conan Doyle",
    language: "en-GB",
    chapterCount: 21,
    pageCount: 236,
    contentHash: "49fd46fb4841da4a54cd034e828a963eccdd78a24b59a0de1ec5dc8781143afc",
  },
  {
    name: "gutenberg-84_frankenstein.epub",
    title: "Frankenstein; or, The modern Prometheus",
    author: "Mary Wollstonecraft Shelley",
    language: "en",
    chapterCount: 32,
    pageCount: 428,
    contentHash: "4af39abf2fce568360b493c01d3d1a1be8cdf01ab2d819cac58c32b9320af4d6",
  },
  {
    name: "gutenberg-1661_the-adventures-of-sherlock-holmes.epub",
    title: "The Adventures of Sherlock Holmes",
    author: "Arthur Conan Doyle",
    language: "en",
    chapterCount: 19,
    pageCount: 565,
    contentHash: "126bb27061e4ba182df9e2325990823c67e378e2b2c4ec4ec24279fe8d2236ab",
  },
  {
    name: "h-g-wells_the-time-machine.epub",
    title: "The Time Machine",
    author: "H. G. Wells",
    language: "en-GB",
    chapterCount: 18,
    pageCount: 178,
    contentHash: "e27f560ac86ace1562b5bed6af83d80add46ce6afb97f951de2c3d04b9e2168c",
  },
  {
    name: "jane-austen_pride-and-prejudice.epub",
    title: "Pride and Prejudice",
    author: "Jane Austen",
    language: "en-GB",
    chapterCount: 65,
    pageCount: 668,
    contentHash: "bc41e616c102d33c4c37b91baaa0c87af9c73838f32d4c75c600939b1c7ea587",
  },
  {
    name: "joseph-conrad_short-fiction.epub",
    title: "Short Fiction",
    author: "Joseph Conrad",
    language: "en-US",
    chapterCount: 102,
    pageCount: 2443,
    contentHash: "c3f7f697a7b2ed3a65850e639cc9e16b96b451c1e2376b18db23df279f7ad211",
  },
  {
    name: "kate-chopin_the-awakening.epub",
    title: "The Awakening",
    author: "Kate Chopin",
    language: "en-US",
    chapterCount: 43,
    pageCount: 276,
    contentHash: "820a31b1ee511c0da7d01a0ea55065fe89d2cde59e6f459ec606d8a8e84220bd",
  },
  {
    name: "mary-shelley_frankenstein.epub",
    title: "Frankenstein",
    author: "Mary Shelley",
    language: "en-GB",
    chapterCount: 39,
    pageCount: 429,
    contentHash: "429b916f452f578062656bb75a3330f600a77a7c4bc81896b8306f06fb8b2124",
  },
  {
    name: "oscar-wilde_the-importance-of-being-earnest.epub",
    title: "The Importance of Being Earnest",
    author: "Oscar Wilde",
    language: "en-GB",
    chapterCount: 10,
    pageCount: 114,
    contentHash: "626f0ed416c283cca4e421a18b1fed3f8db3fa2f1b8e0db0048500f43aa23a7b",
  },
  {
    name: "robert-louis-stevenson_the-strange-case-of-dr-jekyll-and-mr-hyde.epub",
    title: "The Strange Case of Dr. Jekyll and Mr. Hyde",
    author: "Robert Louis Stevenson",
    language: "en-GB",
    chapterCount: 14,
    pageCount: 139,
    contentHash: "8f08fac8cb5990c9836a4bf11bdaca544cebd68988c53f6a84d25c9ab6afd07b",
  },
];

describe("Library import", () => {
  describe.each(FIXTURES)("$name", (expected) => {
    it("becomes a New Book with the file's metadata, Pages and hash", async () => {
      const library = await freshLibrary();

      const book = await importOne(library, await fixture(expected.name));

      expect(book).toMatchObject({
        title: expected.title,
        author: expected.author,
        language: expected.language,
        chapterCount: expected.chapterCount,
        pageCount: expected.pageCount,
        contentHash: expected.contentHash,
        status: "NEW",
        favorite: false,
        cover: { kind: "image" },
      });
      expect(await library.books()).toEqual([book]);
    });

    it("lists its chapters with their start Pages", async () => {
      const library = await freshLibrary();
      const book = await importOne(library, await fixture(expected.name));

      const chapters = await library.chapters(book.id);

      expect(chapters).toHaveLength(expected.chapterCount);
      const pages = chapters.map((chapter) => chapter.page);
      expect(pages).toEqual([...pages].sort((a, b) => a - b));
      expect(pages.every((page) => page >= 1 && page <= book.pageCount)).toBe(true);
      // One line per chapter: indented by depth, then start Page and title.
      expect(
        chapters.map(({ title, depth, page }) => `${"  ".repeat(depth)}${page} ${title}`),
      ).toMatchSnapshot();
    });
  });

  it("starts chapters on the Pages a separate count of each section gives", async () => {
    // Worked out apart from this code: cumulative ADR-0002 character counts at
    // the start of each spine document, where each of these chapters begins.
    const library = await freshLibrary();
    const timeMachine = await importOne(library, await fixture("h-g-wells_the-time-machine.epub"));
    const sherlock = await importOne(
      library,
      await fixture("gutenberg-1661_the-adventures-of-sherlock-holmes.epub"),
    );

    expect((await library.chapters(timeMachine.id)).map((chapter) => chapter.page)).toEqual([
      1, 1, 2, 18, 29, 40, 62, 97, 108, 121, 135, 148, 154, 164, 174, 175, 175, 176,
    ]);
    const stories = (await library.chapters(sherlock.id)).filter(
      (chapter) => chapter.depth === 0 && /^[IVX]+\. /.test(chapter.title),
    );
    expect(stories.map((chapter) => chapter.page)).toEqual([
      2, 47, 95, 132, 181, 220, 268, 308, 360, 403, 446, 496,
    ]);
  });

  it("gives the same Page count and chapter Pages on every import", async () => {
    const file = await fixture("jane-austen_pride-and-prejudice.epub");
    const first = await freshLibrary();
    const second = await freshLibrary();

    const a = await importOne(first, file);
    const b = await importOne(second, file);

    expect(b.pageCount).toBe(a.pageCount);
    expect(await second.chapters(b.id)).toEqual(await first.chapters(a.id));
  });

  it("returns the Book's cover image", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, await fixture("h-g-wells_the-time-machine.epub"));

    const cover = await library.cover(book.id);

    expect(cover?.type).toBe("image/jpeg");
    expect(cover?.size).toBeGreaterThan(0);
    // It is a real, decodable image.
    const bitmap = await createImageBitmap(cover!);
    expect(bitmap.width).toBeGreaterThan(0);
  });

  it("keeps the Book and its cover after the library is reopened", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const book = await importOne(library, await fixture("h-g-wells_the-time-machine.epub"));
    library.close();

    const reopened = await freshLibrary(name);

    expect(await reopened.books()).toEqual([book]);
    expect((await reopened.cover(book.id))?.size).toBeGreaterThan(0);
  });
});

describe("Page count (ADR-0002)", () => {
  it.each([
    [1, 1],
    [1024, 1],
    [1025, 2],
    [2048, 2],
    [2049, 3],
  ])("a Book with %i characters of text has %i Pages", async (length, pages) => {
    const library = await freshLibrary();

    const book = await importOne(
      library,
      buildEpub({
        title: "Counting",
        chapters: [{ title: "One", body: `<p>${text(length)}</p>` }],
      }),
    );

    expect(book.pageCount).toBe(pages);
  });

  it("counts characters across chapters, not per chapter", async () => {
    const library = await freshLibrary();

    const book = await importOne(
      library,
      buildEpub({
        title: "Across",
        chapters: [
          { title: "One", body: `<p>${text(600)}</p>` },
          { title: "Two", body: `<p>${text(600)}</p>` },
        ],
      }),
    );

    expect(book.pageCount).toBe(2);
    expect(await library.chapters(book.id)).toEqual([
      { title: "One", depth: 0, page: 1 },
      { title: "Two", depth: 0, page: 1 },
    ]);
  });

  it("starts a chapter on the Page holding its first character", async () => {
    const library = await freshLibrary();

    const book = await importOne(
      library,
      buildEpub({
        title: "Starts",
        chapters: [
          { title: "One", body: `<p>${text(1024)}</p>` },
          { title: "Two", body: `<p>${text(1024)}</p>` },
          { title: "Three", body: `<p>${text(10)}</p>` },
        ],
      }),
    );

    expect((await library.chapters(book.id)).map((chapter) => chapter.page)).toEqual([1, 2, 3]);
  });

  it.each([
    [1023, 1],
    [1024, 2],
  ])(
    "counts a run of whitespace once (%i letters and one run make %i Pages)",
    async (letters, pages) => {
      const library = await freshLibrary();

      const book = await importOne(
        library,
        buildEpub({
          title: "Spaces",
          chapters: [
            { title: "One", body: `<p>${text(1000)}   \n\n   ${text(letters - 1000)}</p>` },
          ],
        }),
      );

      expect(book.pageCount).toBe(pages);
    },
  );

  it("counts nothing for indentation between elements or at a section's edges", async () => {
    const library = await freshLibrary();

    const book = await importOne(
      library,
      buildEpub({
        title: "Indented",
        chapters: [{ title: "One", body: `\n  <p>${text(1000)}</p>\n  <p>${text(24)} </p>\n` }],
      }),
    );

    // Exactly 1,024 counted characters: one Page.
    expect(book.pageCount).toBe(1);
  });

  it("does not count script or style text", async () => {
    const library = await freshLibrary();

    const book = await importOne(
      library,
      buildEpub({
        title: "Hidden",
        chapters: [
          {
            title: "One",
            body: `<style>p { color: red; ${text(2000)} }</style><p>${text(10)}</p>`,
          },
        ],
      }),
    );

    expect(book.pageCount).toBe(1);
  });
});

describe("Generated cover", () => {
  const noCover = () =>
    buildEpub({
      title: "Plain",
      author: "A. Writer",
      chapters: [{ title: "One", body: "<p>Hi</p>" }],
    });

  it("is given to a Book without a cover image", async () => {
    const library = await freshLibrary();

    const book = await importOne(library, noCover());

    expect(book.cover).toEqual({
      kind: "generated",
      background: expect.any(String),
      foreground: expect.any(String),
    });
    expect(await library.cover(book.id)).toBeNull();
  });

  it("is the same every time the same file is imported", async () => {
    const file = noCover();
    const first = await importOne(await freshLibrary(), file);
    const second = await importOne(await freshLibrary(), file);

    expect(second.cover).toEqual(first.cover);
  });

  it("survives the library being reopened", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const book = await importOne(library, noCover());
    library.close();

    const reopened = await freshLibrary(name);

    expect((await reopened.books())[0]?.cover).toEqual(book.cover);
  });
});

describe("Book facts fallbacks", () => {
  it("names a Book without a title after its file", async () => {
    const library = await freshLibrary();

    const book = await importOne(
      library,
      buildEpub({ filename: "my-notes.epub", chapters: [{ title: "One", body: "<p>Hi</p>" }] }),
    );

    expect(book).toMatchObject({ title: "my-notes", author: null });
  });

  it("reports a file that isn't an EPUB as failed without adding a Book", async () => {
    const library = await freshLibrary();

    const outcomes = await library.import([new File(["hello"], "notes.txt")]);

    expect(outcomes).toEqual([{ file: "notes.txt", status: "failed", reason: "not-epub" }]);
    expect(await library.books()).toEqual([]);
  });

  it("does not add a second Book for a file already in the library", async () => {
    const library = await freshLibrary();
    const file = await fixture("h-g-wells_the-time-machine.epub");
    const book = await importOne(library, file);

    const outcomes = await library.import([file]);

    expect(outcomes).toEqual([{ file: file.name, status: "failed", reason: "duplicate" }]);
    expect(await library.books()).toEqual([book]);
  });
});
