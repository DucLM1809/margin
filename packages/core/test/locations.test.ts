import { Dexie } from "dexie";
import { describe, expect, it } from "vitest";
import {
  isHighlightId,
  type BookLocation,
  type Bookmark,
  type Highlight,
  type SearchHit,
  type TextRange,
} from "../src/index";
import { buildEpub } from "./epub-builder";
import { freshLibrary, importOne, openOne } from "./library-helper";

const CFI = "epubcfi(/6/2!/4/2/1:0)";
const RANGE = "epubcfi(/6/2!/4/2,/1:0,/1:5)";

// The checks are the type errors `pnpm typecheck` expects below; the runs only keep the values used.
describe("a location keyed by Book kind", () => {
  it("takes a CFI in an EPUB and a Page and offset in a PDF", () => {
    const places: BookLocation[] = [
      { kind: "epub", cfi: CFI },
      { kind: "pdf", page: 3, offset: 120 },
    ];
    expect(places.map(({ kind }) => kind)).toEqual(["epub", "pdf"]);
  });

  it("rejects a CFI on a PDF Book's location", () => {
    const places: BookLocation[] = [
      // @ts-expect-error a PDF location has no CFI
      { kind: "pdf", page: 3, offset: 120, cfi: CFI },
      // @ts-expect-error a PDF location is a Page and offset, not a CFI
      { kind: "pdf", cfi: CFI },
    ];
    expect(places).toHaveLength(2);
  });

  it("rejects a CFI on a PDF Book's text range", () => {
    const start = { page: 3, offset: 120 };
    const ranges: TextRange[] = [
      // @ts-expect-error a PDF range has no CFI
      { kind: "pdf", start, end: { page: 3, offset: 140 }, cfi: RANGE },
    ];
    expect(ranges).toHaveLength(1);
  });

  it("rejects a CFI on a PDF Book's Bookmark, Highlight and Search match", () => {
    const start = { page: 3, offset: 120 };
    const end = { page: 3, offset: 140 };
    const id = crypto.randomUUID();
    if (!isHighlightId(id)) throw new Error("not a Highlight id");
    const bookmark: Bookmark = {
      id: "b",
      bookId: "book",
      kind: "pdf",
      page: 3,
      offset: 120,
      // @ts-expect-error a PDF Book's Bookmark has no CFI
      cfi: CFI,
      snippet: "",
      createdAt: 0,
    };
    const highlight: Highlight = {
      id,
      bookId: "book",
      kind: "pdf",
      start,
      end,
      // @ts-expect-error a PDF Book's Highlight has no CFI
      cfi: RANGE,
      colour: "YELLOW",
      text: "",
      note: null,
      createdAt: 0,
      updatedAt: 0,
    };
    const hit: SearchHit = {
      kind: "pdf",
      start,
      end,
      // @ts-expect-error a PDF Book's Search match has no CFI
      cfi: RANGE,
      before: "",
      match: "",
      after: "",
      page: 3,
      chapter: null,
    };
    expect([bookmark.kind, highlight.kind, hit.kind]).toEqual(["pdf", "pdf", "pdf"]);
  });
});

describe("a stored row", () => {
  /** An EPUB Book with a Highlight, Bookmark and Reading position stored with these location fields. */
  async function libraryWithRows({ kind }: { kind?: string }) {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const book = await importOne(
      library,
      buildEpub({ chapters: [{ title: "One", body: "<p>Some text</p>" }] }),
    );
    const id = crypto.randomUUID();
    const of = { bookId: book.id, ...(kind === undefined ? {} : { kind }) };
    const raw = new Dexie(name);
    await raw.open();
    await raw.table("highlights").add({
      ...of,
      id,
      cfi: RANGE,
      colour: "YELLOW",
      text: "Some",
      note: null,
      createdAt: 1,
      updatedAt: 1,
      deletedAt: null,
      origin: "synced",
    });
    await raw.table("bookmarks").add({
      ...of,
      id,
      cfi: CFI,
      page: 1,
      snippet: "Some",
      createdAt: 1,
      deletedAt: null,
      origin: "synced",
    });
    await raw.table("readingPositions").add({
      ...of,
      cfi: CFI,
      chapter: 1,
      page: 1,
      fraction: 0,
      updatedAt: 1,
      recordedOn: { kind: "this-device" },
    });
    return { library, raw, bookId: book.id };
  }

  it("without a kind reads as an EPUB's", async () => {
    const { library, raw, bookId } = await libraryWithRows({});
    raw.close();

    expect(await library.highlights(bookId)).toMatchObject([{ kind: "epub", cfi: RANGE }]);
    expect(await library.bookmarks(bookId)).toMatchObject([{ kind: "epub", cfi: CFI }]);
    expect((await openOne(library, bookId)).position).toBe(CFI);
    expect(await library.books()).toMatchObject([{ progress: { page: 1 } }]);
  });

  it("of a kind this version can't read is left out, and kept", async () => {
    const { library, raw, bookId } = await libraryWithRows({ kind: "djvu" });

    expect(await library.highlights(bookId)).toEqual([]);
    expect(await library.highlightsByBook()).toEqual([]);
    expect(await library.bookmarks(bookId)).toEqual([]);
    expect((await openOne(library, bookId)).position).toBeNull();
    expect(await library.books()).toMatchObject([{ progress: null, lastRead: null }]);
    // Laying the Book out doesn't write over it.
    await library.recordPosition({ bookId, kind: "epub", cfi: CFI, cause: "layout" });

    for (const table of ["highlights", "bookmarks", "readingPositions"]) {
      expect(await raw.table(table).toArray()).toMatchObject([{ kind: "djvu" }]);
    }
    raw.close();
  });
});
