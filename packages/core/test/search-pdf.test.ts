import { describe, expect, it } from "vitest";
import { quoteOfPdf, type PdfReading } from "../src/index";
import { fixture } from "./fixtures";
import { freshLibrary, importOne } from "./library-helper";
import { buildPdf } from "./pdf-builder";

/** Import a PDF and open it, ready to search. */
async function openPdf(file: File): Promise<PdfReading> {
  const library = await freshLibrary();
  const { id } = await importOne(library, file);
  const outcome = await library.open(id);
  if (outcome.status !== "opened" || outcome.reading.kind !== "pdf") {
    throw new Error(`Open failed: ${JSON.stringify(outcome)}`);
  }
  return outcome.reading;
}

/** What each hit found, as it reads in the Book. */
const matches = (results: { hits: { match: string }[] }) => results.hits.map(({ match }) => match);

describe("Search in a PDF Book", () => {
  it("gives each hit its Page, chapter, context and offsets in that Page's text", async () => {
    const reading = await openPdf(await fixture("text-with-outline.pdf"));

    expect(await reading.search("NO DISASTER")).toEqual({
      hits: [
        {
          kind: "pdf",
          // "Letter 1", a line break, then "You will rejoice to hear that ".
          start: { page: 2, offset: 39 },
          end: { page: 2, offset: 50 },
          page: 2,
          chapter: "Letter 1",
          before: "Letter 1 You will rejoice to hear that ",
          match: "no disaster",
          after: " has accompanied the commencement of an…",
        },
      ],
      capped: false,
    });
  });

  it("finds matches in reading order, across the whole Book", async () => {
    const reading = await openPdf(await fixture("text-with-outline.pdf"));

    const { hits } = await reading.search("letter");

    expect(hits.length).toBeGreaterThan(3);
    const places = hits.map(({ start }) => start.page * 10_000 + start.offset);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(new Set(hits.map(({ page }) => page)).size).toBeGreaterThan(2);
  });

  it("finds a phrase across a line break, but not from one Page into the next", async () => {
    const reading = await openPdf(buildPdf([["It was a quiet", "morning."], ["The next Page."]]));

    const { hits } = await reading.search("a quiet morning");

    expect(hits).toMatchObject([
      { match: "a quiet morning", start: { page: 1, offset: 7 }, end: { page: 1, offset: 22 } },
    ]);
    expect((await reading.search("morning. the next")).hits).toEqual([]);
  });

  it("finds a word broken by a hyphen at the end of a line, and one written with it", async () => {
    const reading = await openPdf(buildPdf([["A mon-", "ster of well-", "known fame, re-read."]]));

    expect((await reading.search("monster of")).hits).toMatchObject([
      { match: "mon-ster of", start: { page: 1, offset: 2 }, end: { page: 1, offset: 14 } },
    ]);
    expect(matches(await reading.search("mon-ster"))).toEqual(["mon-ster"]);
    expect(matches(await reading.search("well-known fame"))).toEqual(["well-known fame"]);
    // Only the end of a line may break a word.
    expect(matches(await reading.search("re-read"))).toEqual(["re-read"]);
    expect((await reading.search("reread")).hits).toEqual([]);
  });

  it("ignores case, accents and curly quotes, and reads ligatures as letters", async () => {
    const reading = await openPdf(
      buildPdf([["The caf\u00e9\u2019s \ufb01nal o\ufb01cer (na\u00efve)."]]),
    );

    expect(matches(await reading.search("CAFE'S FINAL"))).toEqual(["caf\u00e9\u2019s final"]);
    expect(matches(await reading.search("naive"))).toEqual(["na\u00efve"]);
    // Characters of a pattern are only characters.
    expect(matches(await reading.search("(n"))).toEqual(["(n"]);
    expect((await reading.search("c.fe")).hits).toEqual([]);
  });

  it("finds Japanese text", async () => {
    const reading = await openPdf(await fixture("synthetic/japanese.pdf"));

    expect(matches(await reading.search("猫である"))).toEqual(["猫である"]);
  });

  it("finds nothing on Pages without text", async () => {
    const reading = await openPdf(await fixture("partly-scanned.pdf"));

    const { hits } = await reading.search("page has text");

    expect(hits.map(({ page }) => page)).toEqual([1, 2]);
  });

  it("starts at 2 characters, and caps the hits at 200, saying so", async () => {
    const line = "word ".repeat(10);
    const reading = await openPdf(buildPdf([Array<string>(20).fill(line), ["word"]]));

    expect((await reading.search("w")).hits).toEqual([]);
    const { hits, capped } = await reading.search("word");
    expect(hits).toHaveLength(200);
    expect(capped).toBe(true);
  });
});

describe("A quote from a PDF Book", () => {
  it("runs on over line breaks, keeping a hyphen that breaks a word", () => {
    expect(quoteOfPdf("It was a quiet\nmorning, and the mon-\nster\u0000 slept.\n")).toBe(
      "It was a quiet morning, and the mon-ster slept.",
    );
  });

  it("joins Chinese and Japanese lines without a space", () => {
    expect(quoteOfPdf("吾輩は猫\nである")).toBe("吾輩は猫である");
  });
});
