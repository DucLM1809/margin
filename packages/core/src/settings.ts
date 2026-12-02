import { PAGE_TURN_STYLES, type PageTurnStyle } from "@margin/epub";

/** Text sizes the reader offers, in CSS px. */
export const TEXT_SIZES = [15, 16, 17, 18, 20, 22, 24] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** Reading faces: Literata, Source Serif, Atkinson Hyperlegible. */
export const TYPEFACES = ["literata", "source-serif", "atkinson"] as const;
export type Typeface = (typeof TYPEFACES)[number];

/** Reader themes: Day, Paper and Night. */
export const READER_THEMES = ["day", "paper", "night"] as const;
export type ReaderTheme = (typeof READER_THEMES)[number];

export const LINE_SPACINGS = ["compact", "normal", "airy"] as const;
export type LineSpacing = (typeof LINE_SPACINGS)[number];

export const MARGINS = ["narrow", "normal", "wide"] as const;
export type Margins = (typeof MARGINS)[number];

// How a Page turn looks: the reader's engine owns the styles it can show.
export { PAGE_TURN_STYLES, type PageTurnStyle } from "@margin/epub";

/** The user's one set of Reading settings, applied to every Book (see CONTEXT.md). */
export interface ReadingSettings {
  textSize: TextSize;
  typeface: Typeface;
  theme: ReaderTheme;
  lineSpacing: LineSpacing;
  margins: Margins;
  pageTurn: PageTurnStyle;
}

export const DEFAULT_READING_SETTINGS: ReadingSettings = {
  textSize: 18,
  typeface: "literata",
  theme: "paper",
  lineSpacing: "normal",
  margins: "normal",
  pageTurn: "fade",
};

/** Line height (unitless, a multiple of the text size) for a line spacing. */
export function lineHeightOf(spacing: LineSpacing): number {
  switch (spacing) {
    case "compact":
      return 1.42;
    case "normal":
      return 1.6;
    case "airy":
      return 1.85;
    default: {
      const _exhaustive: never = spacing;
      return _exhaustive;
    }
  }
}

/** Space (px) between each Screen's text and its left and right edges. */
export function marginWidthOf(margins: Margins): number {
  switch (margins) {
    case "narrow":
      return 16;
    case "normal":
      return 26;
    case "wide":
      return 40;
    default: {
      const _exhaustive: never = margins;
      return _exhaustive;
    }
  }
}

/**
 * Reading settings from stored data, which may come from an older version or
 * be damaged: any value Margin doesn't offer falls back to its default.
 */
export function parseReadingSettings(stored: unknown): ReadingSettings {
  const field = (key: keyof ReadingSettings): unknown =>
    typeof stored === "object" && stored !== null && key in stored
      ? Reflect.get(stored, key)
      : undefined;
  const pick = <T>({
    choices,
    key,
    fallback,
  }: {
    choices: readonly T[];
    key: keyof ReadingSettings;
    fallback: T;
  }): T => choices.find((choice) => choice === field(key)) ?? fallback;
  const defaults = DEFAULT_READING_SETTINGS;
  return {
    textSize: pick({ choices: TEXT_SIZES, key: "textSize", fallback: defaults.textSize }),
    typeface: pick({ choices: TYPEFACES, key: "typeface", fallback: defaults.typeface }),
    theme: pick({ choices: READER_THEMES, key: "theme", fallback: defaults.theme }),
    lineSpacing: pick({
      choices: LINE_SPACINGS,
      key: "lineSpacing",
      fallback: defaults.lineSpacing,
    }),
    margins: pick({ choices: MARGINS, key: "margins", fallback: defaults.margins }),
    pageTurn: pick({ choices: PAGE_TURN_STYLES, key: "pageTurn", fallback: defaults.pageTurn }),
  };
}
