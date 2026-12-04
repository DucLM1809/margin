import { describe, expect, it } from "vitest";
import { buildEpub, text } from "./epub-builder";
import { fixture } from "./fixtures";
import { freshLibrary, importOne, openOne } from "./library-helper";

/** Open a Book made of these chapters, ready to search. */
async function bookOf(chapters: { title: string; body: string }[]) {
  const library = await freshLibrary();
  const book = await importOne(library, buildEpub({ title: "Searched", chapters }));
  return openOne(library, book.id);
}

/** Open a one-chapter Book with this body markup, ready to search. */
const bookWith = (body: string) => bookOf([{ title: "Only", body }]);

/** What each hit found, as it reads in the Book. */
const matches = (results: { hits: { match: string }[] }) => results.hits.map(({ match }) => match);

describe("Search in book", () => {
  it("ignores case", async () => {
    const reading = await bookWith("<p>The fox, a Fox and the FOX.</p>");

    expect(matches(await reading.search("fOx"))).toEqual(["fox", "Fox", "FOX"]);
  });

  it("ignores accents, both ways", async () => {
    const reading = await bookWith("<p>A naïve man met a naive woman at the café.</p>");

    expect(matches(await reading.search("naive"))).toEqual(["naïve", "naive"]);
    expect(matches(await reading.search("naïve"))).toEqual(["naïve", "naive"]);
    expect(matches(await reading.search("CAFE"))).toEqual(["café"]);
  });

  it("finds accents written as a letter and a combining mark", async () => {
    const reading = await bookWith("<p>A nai\u0308ve plan.</p>");

    expect(matches(await reading.search("naive"))).toEqual(["nai\u0308ve"]);
  });

  it("matches curly apostrophes with straight ones", async () => {
    const reading = await bookWith("<p>I don’t know.</p>");

    expect(matches(await reading.search("don't"))).toEqual(["don’t"]);
  });

  it("finds a phrase across inline formatting, line breaks and runs of whitespace", async () => {
    const reading = await bookWith(
      "<p>It was a <i>quiet</i>\n     morning, <b>very <em>quiet</em></b><br/>indeed.</p>",
    );

    expect(matches(await reading.search("a quiet morning"))).toEqual(["a quiet morning"]);
    expect(matches(await reading.search("quiet  indeed"))).toEqual(["quiet indeed"]);
  });

  it("never matches across paragraphs", async () => {
    const reading = await bookWith(
      "<p>The end of one</p><p>start of two</p><h2>Heading</h2><div>text<p>inner</p>tail</div>",
    );

    expect((await reading.search("one start")).hits).toEqual([]);
    expect((await reading.search("two heading")).hits).toEqual([]);
    expect((await reading.search("text inner")).hits).toEqual([]);
    expect(matches(await reading.search("of two"))).toEqual(["of two"]);
  });

  it("skips text that is never shown", async () => {
    const reading = await bookWith("<p>shown</p><style>p { color: red } /* hidden */</style>");

    expect((await reading.search("hidden")).hits).toEqual([]);
  });

  it("starts at 2 characters", async () => {
    const reading = await bookWith("<p>a b ab</p>");

    expect((await reading.search("a")).hits).toEqual([]);
    expect((await reading.search("  b ")).hits).toEqual([]);
    expect(matches(await reading.search("ab"))).toEqual(["ab"]);
  });

  it("caps the hits at 200, saying so", async () => {
    const many = await bookWith(`<p>${"word ".repeat(250)}</p>`);
    const exactly = await bookWith(`<p>${"word ".repeat(200)}</p>`);

    const capped = await many.search("word");
    const all = await exactly.search("word");

    expect(capped.hits).toHaveLength(200);
    expect(capped.capped).toBe(true);
    expect(all.hits).toHaveLength(200);
    expect(all.capped).toBe(false);
  });

  it("gives each hit its range CFI, chapter, Page and context", async () => {
    // Chapter Two starts on Page 2, at character 2,000; "needle" is 960 characters into it: Page 3.
    const reading = await bookOf([
      { title: "One", body: `<p>${text(2000)}</p>` },
      {
        title: "Two",
        body: `<p>${"x".repeat(938)} the words before the needle and the words after it ${"y".repeat(100)}</p>`,
      },
    ]);

    const [hit, ...rest] = (await reading.search("needle")).hits;

    expect(rest).toEqual([]);
    expect(hit).toMatchObject({ chapter: "Two", page: 3, match: "needle" });
    expect(hit?.cfi).toBe("epubcfi(/6/4!/4/2,/1:960,/1:966)");
    expect(hit && reading.locate(hit.cfi).page).toBe(3);
    // About 48 characters either side, cut at a word.
    expect(hit?.before).toBe("…the words before the ");
    expect(hit?.after).toBe(" and the words after it…");
  });

  it("gives context in full when the paragraph is short", async () => {
    const reading = await bookWith("<p>Find the <i>needle</i> here.</p>");

    const [hit] = (await reading.search("needle")).hits;

    expect(hit).toMatchObject({ before: "Find the ", match: "needle", after: " here." });
  });

  it("gives CFIs for a section as the reader shows it, when the section has no head", async () => {
    const library = await freshLibrary();
    const file = buildEpub({
      title: "Headless",
      chapters: [{ title: "Only", body: "" }],
      extraFiles: {
        // The reader adds a head before showing it: html > body is then step /4.
        "OEBPS/c0.xhtml": `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><body><p>Find the needle.</p></body></html>`,
      },
    });
    const reading = await openOne(library, (await importOne(library, file)).id);

    const [hit] = (await reading.search("needle")).hits;

    expect(hit?.cfi).toBe("epubcfi(/6/2!/4/2,/1:9,/1:15)");
  });

  it("reads a section that isn't valid XHTML as HTML, as the reader shows it", async () => {
    const library = await freshLibrary();
    const file = buildEpub({
      title: "Invalid",
      chapters: [{ title: "Only", body: "" }],
      extraFiles: {
        "OEBPS/c0.xhtml": `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p>Find the needle<br></p></body></html>`,
      },
    });
    const reading = await openOne(library, (await importOne(library, file)).id);

    expect((await reading.search("needle")).hits.map(({ cfi }) => cfi)).toEqual([
      "epubcfi(/6/2!/4/2,/1:9,/1:15)",
    ]);
    // Not the parser's error message.
    expect((await reading.search("error")).hits).toEqual([]);
  });

  it("finds a name across a real Book, in reading order", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, await fixture("h-g-wells_the-time-machine.epub"));
    const reading = await openOne(library, book.id);

    const { hits, capped } = await reading.search("weena");

    expect(hits.length).toBeGreaterThan(20);
    expect(capped).toBe(false);
    expect(hits.every(({ match }) => match === "Weena")).toBe(true);
    const pages = hits.map(({ page }) => page);
    expect(pages).toEqual([...pages].sort((a, b) => a - b));
    expect(hits.every(({ chapter }) => chapter !== null)).toBe(true);
  });
});
