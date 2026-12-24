import {
  type HighlightColour,
  lineHeightOf,
  marginWidthOf,
  type ReaderTheme,
  type ReadingSettings,
  type Typeface,
} from "@margin/core";
import type { BookStyle } from "@margin/epub";
import { useMediaQuery } from "./use-media-query";
// The reading faces' Latin and Latin Extended files (regular, italic, bold,
// bold italic) as @font-face rules, for the Book's frame to load as blob URLs.
import atkinson400 from "@fontsource/atkinson-hyperlegible/latin-400.css?inline";
import atkinson400Italic from "@fontsource/atkinson-hyperlegible/latin-400-italic.css?inline";
import atkinson700 from "@fontsource/atkinson-hyperlegible/latin-700.css?inline";
import atkinson700Italic from "@fontsource/atkinson-hyperlegible/latin-700-italic.css?inline";
import atkinsonExt400 from "@fontsource/atkinson-hyperlegible/latin-ext-400.css?inline";
import atkinsonExt400Italic from "@fontsource/atkinson-hyperlegible/latin-ext-400-italic.css?inline";
import atkinsonExt700 from "@fontsource/atkinson-hyperlegible/latin-ext-700.css?inline";
import atkinsonExt700Italic from "@fontsource/atkinson-hyperlegible/latin-ext-700-italic.css?inline";
import literata400 from "@fontsource/literata/latin-400.css?inline";
import literata400Italic from "@fontsource/literata/latin-400-italic.css?inline";
import literata700 from "@fontsource/literata/latin-700.css?inline";
import literata700Italic from "@fontsource/literata/latin-700-italic.css?inline";
import literataExt400 from "@fontsource/literata/latin-ext-400.css?inline";
import literataExt400Italic from "@fontsource/literata/latin-ext-400-italic.css?inline";
import literataExt700 from "@fontsource/literata/latin-ext-700.css?inline";
import literataExt700Italic from "@fontsource/literata/latin-ext-700-italic.css?inline";
import sourceSerif400 from "@fontsource/source-serif-4/latin-400.css?inline";
import sourceSerif400Italic from "@fontsource/source-serif-4/latin-400-italic.css?inline";
import sourceSerif700 from "@fontsource/source-serif-4/latin-700.css?inline";
import sourceSerif700Italic from "@fontsource/source-serif-4/latin-700-italic.css?inline";
import sourceSerifExt400 from "@fontsource/source-serif-4/latin-ext-400.css?inline";
import sourceSerifExt400Italic from "@fontsource/source-serif-4/latin-ext-400-italic.css?inline";
import sourceSerifExt700 from "@fontsource/source-serif-4/latin-ext-700.css?inline";
import sourceSerifExt700Italic from "@fontsource/source-serif-4/latin-ext-700-italic.css?inline";

const FONT_FACES: Record<Typeface, string> = {
  literata: [
    literataExt400,
    literataExt400Italic,
    literataExt700,
    literataExt700Italic,
    literata400,
    literata400Italic,
    literata700,
    literata700Italic,
  ].join("\n"),
  "source-serif": [
    sourceSerifExt400,
    sourceSerifExt400Italic,
    sourceSerifExt700,
    sourceSerifExt700Italic,
    sourceSerif400,
    sourceSerif400Italic,
    sourceSerif700,
    sourceSerif700Italic,
  ].join("\n"),
  atkinson: [
    atkinsonExt400,
    atkinsonExt400Italic,
    atkinsonExt700,
    atkinsonExt700Italic,
    atkinson400,
    atkinson400Italic,
    atkinson700,
    atkinson700Italic,
  ].join("\n"),
};

/** The design token holding each reading face's font-family list. */
export function typefaceToken(typeface: Typeface): string {
  switch (typeface) {
    case "literata":
      return "--read-literata";
    case "source-serif":
      return "--read-source";
    case "atkinson":
      return "--read-atkinson";
    default: {
      const _exhaustive: never = typeface;
      return _exhaustive;
    }
  }
}

/**
 * Props for an element showing a reader theme: styles.css gives it the
 * theme's palette (--reader-page, --ink and the rest).
 */
export function readerThemeProps(theme: ReaderTheme): { "data-reader-theme": ReaderTheme } {
  return { "data-reader-theme": theme };
}

/**
 * How a Book's text looks under these Reading settings. Colours and faces come
 * from the design tokens as resolved on `themed`, an element showing the theme.
 */
export function bookStyleOf({
  settings,
  themed,
  reducedMotion,
}: {
  settings: ReadingSettings;
  themed: Element;
  reducedMotion: boolean;
}): BookStyle {
  const tokens = getComputedStyle(themed);
  return {
    fontFamily: tokens.getPropertyValue(typefaceToken(settings.typeface)).trim(),
    fontFaces: FONT_FACES[settings.typeface],
    fontSize: settings.textSize,
    lineHeight: lineHeightOf(settings.lineSpacing),
    margin: marginWidthOf(settings.margins),
    color: tokens.getPropertyValue("--ink").trim(),
    paper: tokens.getPropertyValue("--reader-page").trim(),
    tone: toneOf(settings.theme),
    selection: {
      fill: tokens.getPropertyValue("--reader-selection").trim(),
      outline: tokens.getPropertyValue("--reader-selection-line").trim(),
    },
    // A curl moves; a fade doesn't.
    pageTurn: reducedMotion && settings.pageTurn === "curl" ? "fade" : settings.pageTurn,
  };
}

/** Whether a reader theme's page is light with dark text, or dark with light text. */
function toneOf(theme: ReaderTheme): BookStyle["tone"] {
  switch (theme) {
    case "day":
    case "paper":
      return "light";
    case "night":
      return "dark";
    default: {
      const _exhaustive: never = theme;
      return _exhaustive;
    }
  }
}

/**
 * How each Highlight colour looks. `fill` is its CSS fill on the reader theme
 * showing (tokens.css): the Book's Highlights are drawn in the app's document,
 * inside the themed reader, so the fill follows the theme without being drawn
 * again. `swatch` is the class of its swatch in the Highlight popover, the
 * same in every theme.
 */
export const HIGHLIGHT_LOOK: Record<HighlightColour, { fill: string; swatch: string }> = {
  YELLOW: { fill: "var(--reader-hl-yellow)", swatch: "bg-sw-butter" },
  GREEN: { fill: "var(--reader-hl-green)", swatch: "bg-sw-sage" },
  PINK: { fill: "var(--reader-hl-pink)", swatch: "bg-sw-blush" },
};

/** Whether the user asks for reduced motion, kept up to date. */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery("(prefers-reduced-motion: reduce)");
}
