import { PAGE_TURN_STYLES, type PageTurnStyle } from "@margin/epub";
import { z } from "zod";
import { DeviceId } from "./api/auth";
import { READER_THEMES, TYPEFACES, type SharedReadingSetting } from "./api/sync";
import type { FieldChange } from "./storage";

/** Text sizes the reader offers, in CSS px. */
export const TEXT_SIZES = [15, 16, 17, 18, 20, 22, 24] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

// Reading faces and reader themes: the shared settings' choices travel in Sync.
export { READER_THEMES, TYPEFACES } from "./api/sync";
export type Typeface = (typeof TYPEFACES)[number];
export type ReaderTheme = (typeof READER_THEMES)[number];

export const LINE_SPACINGS = ["compact", "normal", "airy"] as const;
export type LineSpacing = (typeof LINE_SPACINGS)[number];

export const MARGINS = ["narrow", "normal", "wide"] as const;
export type Margins = (typeof MARGINS)[number];

// How a Page turn looks: the reader's engine owns the styles it can show.
export { PAGE_TURN_STYLES, type PageTurnStyle } from "@margin/epub";

/**
 * The user's Reading settings, applied to every Book (see CONTEXT.md): theme,
 * typeface and page-turn style are one set across Devices; text size, line
 * spacing and margins belong to this Device.
 */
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

/** The Reading settings that are one set across the Account's Devices, and sync. */
export const SHARED_READING_SETTINGS = [
  "theme",
  "typeface",
  "pageTurn",
] as const satisfies readonly SharedReadingSetting[];

/** The Reading settings that belong to this Device and never sync. */
export type DeviceReadingSettings = Omit<ReadingSettings, SharedReadingSetting>;

/** This Device's own Reading settings from stored data, any value Margin doesn't offer at its default. */
export function parseDeviceReadingSettings(stored: unknown): DeviceReadingSettings {
  const { textSize, lineSpacing, margins } = parseReadingSettings(stored);
  return { textSize, lineSpacing, margins };
}

/** A change made on no Device: any change made on one wins over it. */
const UNCHANGED: FieldChange = { at: 0, madeOn: { kind: "this-device" } };

const StoredChange = z.object({
  at: z.number().int().nonnegative(),
  madeOn: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("this-device") }),
    z.object({ kind: z.literal("other-device"), deviceId: DeviceId }),
  ]),
}) satisfies z.ZodType<FieldChange>;

/** One shared setting as stored: its value and the change it holds; at its default, unchanged, when damaged. */
function storedSetting<Value extends string>({
  value,
  fallback,
}: {
  value: z.ZodType<Value>;
  fallback: Value;
}) {
  return z.object({ value, change: StoredChange }).catch({ value: fallback, change: UNCHANGED });
}

/**
 * The shared Reading settings as stored (settings key "sharedReading"), each
 * with the change it holds, so Sync keeps the newest change to each.
 */
const StoredSharedReadingSettings = z.object({
  theme: storedSetting({ value: z.enum(READER_THEMES), fallback: DEFAULT_READING_SETTINGS.theme }),
  typeface: storedSetting({
    value: z.enum(TYPEFACES),
    fallback: DEFAULT_READING_SETTINGS.typeface,
  }),
  /** As received, so a style only a later version knows is kept until this Device updates. */
  pageTurn: storedSetting<string>({
    value: z.string().min(1),
    fallback: DEFAULT_READING_SETTINGS.pageTurn,
  }),
}) satisfies z.ZodType<Record<SharedReadingSetting, unknown>>;
export type SharedReadingSettings = z.infer<typeof StoredSharedReadingSettings>;

/**
 * The shared Reading settings from stored data: a theme or typeface Margin
 * doesn't offer, or a setting damaged or not stored, at its default, changed
 * on no Device.
 */
export function parseSharedReadingSettings(stored: unknown): SharedReadingSettings {
  return StoredSharedReadingSettings.parse(
    typeof stored === "object" && stored !== null ? stored : {},
  );
}

/** Shared Reading settings with these values, each changed on no Device: as a Device kept them before they synced. */
export function unchangedSharedSettings(
  settings: Pick<ReadingSettings, SharedReadingSetting>,
): SharedReadingSettings {
  return {
    theme: { value: settings.theme, change: UNCHANGED },
    typeface: { value: settings.typeface, change: UNCHANGED },
    pageTurn: { value: settings.pageTurn, change: UNCHANGED },
  };
}

/**
 * Shared Reading settings with each one brought from another Device taken
 * as changed on no Device: they belong to the Account the Device was signed
 * in to then, perhaps not the one it joins now, whose settings then win.
 */
export function withoutOtherDevicesChanges(shared: SharedReadingSettings): SharedReadingSettings {
  const keep = <Setting extends { change: FieldChange }>(setting: Setting): Setting =>
    setting.change.madeOn.kind === "this-device" ? setting : { ...setting, change: UNCHANGED };
  return {
    theme: keep(shared.theme),
    typeface: keep(shared.typeface),
    pageTurn: keep(shared.pageTurn),
  };
}

/**
 * The Reading settings this Device applies: its own, and the shared ones'
 * values, a page-turn style it doesn't know as Fade.
 */
export function readingSettingsOf({
  device,
  shared,
}: {
  device: DeviceReadingSettings;
  shared: SharedReadingSettings;
}): ReadingSettings {
  return {
    ...device,
    theme: shared.theme.value,
    typeface: shared.typeface.value,
    pageTurn: PAGE_TURN_STYLES.find((style) => style === shared.pageTurn.value) ?? "fade",
  };
}

/** The Reading settings that differ between two sets: those `to` changes from `from`. */
export function changedReadingSettings({
  from,
  to,
}: {
  from: ReadingSettings;
  to: ReadingSettings;
}): Partial<ReadingSettings> {
  return {
    ...(to.textSize === from.textSize ? {} : { textSize: to.textSize }),
    ...(to.typeface === from.typeface ? {} : { typeface: to.typeface }),
    ...(to.theme === from.theme ? {} : { theme: to.theme }),
    ...(to.lineSpacing === from.lineSpacing ? {} : { lineSpacing: to.lineSpacing }),
    ...(to.margins === from.margins ? {} : { margins: to.margins }),
    ...(to.pageTurn === from.pageTurn ? {} : { pageTurn: to.pageTurn }),
  };
}
