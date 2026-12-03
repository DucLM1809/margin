import { textOf } from "@margin/epub";
import { afterEach, describe, expect, it } from "vitest";

// The text a Highlight keeps (and an Export quotes), read from a range of a
// Book's laid-out XHTML: one line per paragraph, whitespace as it is shown.

let shown: HTMLElement | null = null;

afterEach(() => {
  shown?.remove();
  shown = null;
});

/** Lay out markup, and the range from the start of `from`'s text to the end of `to`'s. */
function rangeOver({ markup, from, to }: { markup: string; from: string; to: string }): Range {
  shown = document.createElement("section");
  shown.innerHTML = markup;
  document.body.append(shown);
  const start = shown.querySelector(from)?.firstChild;
  const end = shown.querySelector(to)?.lastChild;
  if (!start || !end) throw new Error("No such text");
  const range = document.createRange();
  range.setStart(start, 0);
  range.setEnd(end, end.textContent?.length ?? 0);
  return range;
}

describe("A Highlight's text", () => {
  it("keeps a paragraph hard-wrapped in the EPUB's source on one line", () => {
    const range = rangeOver({
      markup: "<p id='a'>It was the best\n      of times,\tit was\r\n the worst.</p>",
      from: "#a",
      to: "#a",
    });

    expect(textOf(range)).toBe("It was the best of times, it was the worst.");
  });

  it("puts each paragraph on its own line, with or without whitespace between them", () => {
    const range = rangeOver({
      markup:
        "<p id='a'>First.</p><p>Second.</p>\n    <h2>Third</h2><div><p id='b'>Fourth.</p></div>",
      from: "#a",
      to: "#b",
    });

    expect(textOf(range)).toBe("First.\nSecond.\nThird\nFourth.");
  });

  it("keeps inline elements in the line, and breaks at a line break", () => {
    const range = rangeOver({
      markup:
        "<p id='a'>Some <em>marked</em> words,<br/>a new line,</p><p id='b'>no&nbsp;break</p>",
      from: "#a",
      to: "#b",
    });

    expect(textOf(range)).toBe("Some marked words,\na new line,\nno\u00a0break");
  });

  it("is only the part of a text node the range holds", () => {
    const range = rangeOver({ markup: "<p id='a'>quick brown fox</p>", from: "#a", to: "#a" });
    const node = range.startContainer;
    range.setStart(node, 6);
    range.setEnd(node, 11);

    expect(textOf(range)).toBe("brown");
  });
});
