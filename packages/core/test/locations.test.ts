import { describe, expect, it } from "vitest";
import {
  isHighlightId,
  type BookLocation,
  type Bookmark,
  type Highlight,
  type SearchHit,
  type TextRange,
} from "../src/index";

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
