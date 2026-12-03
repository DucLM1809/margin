import {
  highlightCount,
  type HighlightColour,
  type HighlightGroup,
  type PlacedHighlight,
} from "./highlights";

/** Which Highlights an Export holds: every Book's, or one Book's. */
export type ExportScope = { kind: "all" } | { kind: "book"; bookId: string };

/** An Export (see CONTEXT.md): a Markdown file for the app to save, and what it holds. */
export interface NotesExport {
  /** `margin-notes-YYYY-MM-DD.md`, or `<title>-notes-YYYY-MM-DD.md` for one Book. */
  filename: string;
  markdown: string;
  /** How many Highlights it holds; never 0. */
  highlightCount: number;
}

/** Colour names as an Export writes them. */
const COLOUR_NAMES: Record<HighlightColour, string> = {
  YELLOW: "Yellow",
  GREEN: "Green",
  PINK: "Pink",
};

/**
 * The Export of the Highlights in `scope`, the Books in the groups' order,
 * dated `date` on the Device's clock; or null when there are none.
 */
export function notesExport({
  groups,
  scope,
  date,
}: {
  groups: readonly HighlightGroup[];
  scope: ExportScope;
  date: Date;
}): NotesExport | null {
  const chosen = inScope({ groups, scope });
  const count = chosen === null ? 0 : highlightCount(chosen.groups);
  if (chosen === null || count === 0) return null;
  return {
    filename: `${filenameSafe(chosen.filenameStart)}-notes-${localDate(date)}.md`,
    markdown: chosen.groups.map(bookMarkdown).join("\n"),
    highlightCount: count,
  };
}

/** The groups in `scope`, and what its filename starts with; null for a Book with no group. */
function inScope({
  groups,
  scope,
}: {
  groups: readonly HighlightGroup[];
  scope: ExportScope;
}): { filenameStart: string; groups: readonly HighlightGroup[] } | null {
  switch (scope.kind) {
    case "all":
      return { filenameStart: "margin", groups };
    case "book": {
      const group = groups.find(({ book }) => book.id === scope.bookId);
      return group ? { filenameStart: group.book.title, groups: [group] } : null;
    }
    default: {
      const _exhaustive: never = scope;
      return _exhaustive;
    }
  }
}

/**
 * `# Title`, the `*Author*` line when there is an author, then each Highlight.
 * Title and author come from the EPUB, so each is put on one line and escaped.
 */
function bookMarkdown({ book, highlights }: HighlightGroup): string {
  const author = book.author === null ? "" : oneLine(book.author);
  const blocks = [
    `# ${escapeInline(oneLine(book.title))}`,
    ...(author === "" ? [] : [`*${escapeInline(author)}*`]),
    ...highlights.flatMap(highlightBlocks),
  ];
  return `${blocks.join("\n\n")}\n`;
}

/** The quote, one `> ` line per paragraph; the Note's paragraphs; then Page and colour. */
function highlightBlocks({ text, note, colour, place }: PlacedHighlight): string[] {
  const quote = paragraphsOf(text)
    .map((paragraph) => `> ${paragraph}`)
    .join("\n>\n");
  const where = place === null ? [] : [`Page ${place.page}`];
  return [
    quote,
    ...(note === null ? [] : paragraphsOf(note)),
    [...where, COLOUR_NAMES[colour]].join(" · "),
  ];
}

/**
 * Text's paragraphs, one per line, as plain Markdown text: trimmed, so no
 * indent makes a code block, and escaped so nothing in it reads as markup.
 */
function paragraphsOf(text: string): string[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const trimmed = line.trim();
    return trimmed === "" ? [] : [escapeLineStart(escapeInline(trimmed))];
  });
}

/** Text with every run of whitespace, line breaks included, as one space, trimmed. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Characters that could make inline markup anywhere in a line: emphasis, code,
 * strikethrough, links and images, HTML, entities, table cells, and the
 * backslash itself.
 */
const INLINE_MARKUP = /[\\`*_~[\]<>&|]/g;

/** Text with a backslash before each character that could make inline markup. */
function escapeInline(text: string): string {
  return text.replace(INLINE_MARKUP, "\\$&");
}

/**
 * An inline-escaped line with a backslash before any character that would
 * still make it a heading, list, rule or setext underline.
 */
function escapeLineStart(line: string): string {
  if (/^\d+[.)]/.test(line)) return line.replace(/^\d+/, "$&\\");
  return /^[#+\-=]/.test(line) ? `\\${line}` : line;
}

/** Characters invalid in a filename on Windows or macOS, and control characters. */
// eslint-disable-next-line no-control-regex -- control characters are invalid in Windows filenames
const UNSAFE_IN_FILENAME = /[<>:"/\\|?*\u0000-\u001f]/g;

/** A title with each character invalid in a filename on Windows or macOS replaced by `-`. */
function filenameSafe(title: string): string {
  return title.replace(UNSAFE_IN_FILENAME, "-");
}

/** YYYY-MM-DD of a moment on the Device's local clock. */
function localDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
