import {
  LINE_SPACINGS,
  MARGINS,
  PAGE_TURN_STYLES,
  READER_THEMES,
  TEXT_SIZES,
  TYPEFACES,
  lineHeightOf,
  type ReadingSettings,
} from "@margin/core";
import { SegmentedControl, Stepper } from "@margin/ui";
import { useId, type CSSProperties, type ReactNode } from "react";
import { t } from "../i18n/t";
import { readerThemeProps, typefaceToken } from "../reading-style";

/** A Reading setting the controls can show. */
export type SettingField = keyof ReadingSettings;

/**
 * How theme, typeface and text size look: tiles drawn in each choice, or
 * plain ink-filled segments and a one-row Stepper (the phone Settings).
 */
type ControlsLook = "tiles" | "plain";

/**
 * The Reading settings controls, shared by Text & theme and Settings: a
 * Stepper for text size, buttons for typeface, tiles for theme and Segmented
 * controls for the rest. Each change applies at once through `onChange`.
 */
export function ReadingSettingsControls({
  fields,
  settings,
  onChange,
  reducedMotion,
  curlShowsAsFade = false,
  look = "tiles",
}: {
  fields: readonly SettingField[];
  settings: ReadingSettings;
  onChange: (settings: ReadingSettings) => void;
  reducedMotion: boolean;
  /** Whether these are for a Book that can't curl, a PDF. */
  curlShowsAsFade?: boolean;
  look?: ControlsLook;
}) {
  return (
    <div data-reading-settings className="flex flex-col gap-5">
      {fields.map((field) => (
        <Field
          key={field}
          field={field}
          settings={settings}
          onChange={onChange}
          reducedMotion={reducedMotion}
          curlShowsAsFade={curlShowsAsFade}
          look={look}
        />
      ))}
    </div>
  );
}

/**
 * What to focus when a sheet of these controls opens: the first of them a
 * reader can use, an enabled button or a chosen radio.
 */
export const FIRST_SETTING_CONTROL =
  '[data-reading-settings] :is(button:not([aria-disabled="true"]), input:checked)';

function Field({
  field,
  settings,
  onChange,
  reducedMotion,
  curlShowsAsFade,
  look,
}: {
  field: SettingField;
  settings: ReadingSettings;
  onChange: (settings: ReadingSettings) => void;
  reducedMotion: boolean;
  curlShowsAsFade: boolean;
  look: ControlsLook;
}) {
  switch (field) {
    case "textSize":
      return (
        <Stepper
          label={t("settings.textSize")}
          values={TEXT_SIZES}
          value={settings.textSize}
          onChange={(textSize) => onChange({ ...settings, textSize })}
          format={(size) => t("settings.textSize.option", { size })}
          smallerLabel={t("settings.textSize.smaller")}
          largerLabel={t("settings.textSize.larger")}
          layout={look === "plain" ? "row" : "stacked"}
        />
      );
    case "typeface":
      if (look === "plain") {
        return (
          <SegmentedControl
            legend={t("settings.typeface")}
            options={TYPEFACES.map((typeface) => ({
              value: typeface,
              // A third of a phone fits only the short name: shown, while the full one names it.
              label: (
                <>
                  <span aria-hidden="true">{t(`settings.typeface.${typeface}.short`)}</span>
                  <span className="sr-only">{t(`settings.typeface.${typeface}`)}</span>
                </>
              ),
            }))}
            value={settings.typeface}
            onChange={(typeface) => onChange({ ...settings, typeface })}
            chosen="ink"
          />
        );
      }
      return (
        <Tiles
          legend={t("settings.typeface")}
          options={TYPEFACES.map((typeface) => ({
            value: typeface,
            style: { fontFamily: `var(${typefaceToken(typeface)})` },
            tile: (
              <span className="flex min-h-12 w-full items-center justify-center px-1 py-1 text-center text-[15px] leading-tight">
                {t(`settings.typeface.${typeface}`)}
              </span>
            ),
          }))}
          value={settings.typeface}
          onChange={(typeface) => onChange({ ...settings, typeface })}
        />
      );
    case "theme":
      if (look === "plain") {
        return (
          <SegmentedControl
            legend={t("settings.theme")}
            options={READER_THEMES.map((theme) => ({
              value: theme,
              label: t(`settings.theme.${theme}`),
            }))}
            value={settings.theme}
            onChange={(theme) => onChange({ ...settings, theme })}
            chosen="ink"
          />
        );
      }
      return (
        <Tiles
          legend={t("settings.theme")}
          options={READER_THEMES.map((theme) => ({
            value: theme,
            tile: (
              <span
                {...readerThemeProps(theme)}
                className="flex w-full flex-col items-center gap-0.5 rounded-md bg-reader-page px-2 pt-2 pb-1.5 text-ink"
              >
                <span aria-hidden="true" className="font-display text-2xl leading-none font-bold">
                  {t("settings.theme.sample")}
                </span>
                <span className="text-sm font-semibold">{t(`settings.theme.${theme}`)}</span>
              </span>
            ),
          }))}
          value={settings.theme}
          onChange={(theme) => onChange({ ...settings, theme })}
        />
      );
    case "lineSpacing":
      return (
        <SegmentedControl
          legend={t("settings.lineSpacing")}
          options={LINE_SPACINGS.map((lineSpacing) => ({
            value: lineSpacing,
            label: t(`settings.lineSpacing.${lineSpacing}`),
          }))}
          value={settings.lineSpacing}
          onChange={(lineSpacing) => onChange({ ...settings, lineSpacing })}
        />
      );
    case "margins":
      return (
        <SegmentedControl
          legend={t("settings.margins")}
          options={MARGINS.map((margins) => ({
            value: margins,
            label: t(`settings.margins.${margins}`),
          }))}
          value={settings.margins}
          onChange={(margins) => onChange({ ...settings, margins })}
        />
      );
    case "pageTurn":
      return (
        <SegmentedControl
          legend={t("settings.pageTurn")}
          options={PAGE_TURN_STYLES.map((pageTurn) => ({
            value: pageTurn,
            label: t(`settings.pageTurn.${pageTurn}`),
          }))}
          value={settings.pageTurn}
          onChange={(pageTurn) => onChange({ ...settings, pageTurn })}
          description={
            settings.pageTurn !== "curl"
              ? null
              : reducedMotion
                ? t("settings.pageTurn.reducedMotion")
                : curlShowsAsFade
                  ? t("settings.pageTurn.pdf")
                  : null
          }
        />
      );
    default: {
      const _exhaustive: never = field;
      return _exhaustive;
    }
  }
}

/**
 * One setting as a row of three tiles, a radio group: the typeface buttons,
 * each set in its own face, and the theme tiles, each drawn in its theme.
 */
function Tiles<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: readonly { value: T; tile: ReactNode; style?: CSSProperties }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const group = useId();
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className="mb-2 p-0 text-sm font-bold text-ink-2">{legend}</legend>
      <div className="grid grid-cols-3 gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            style={option.style}
            // The chosen tile: an ink border, thickened by a ring outside it.
            // The padding keeps a gap of sheet colour between the border and
            // a theme's own palette, so it shows against Night too.
            className="relative flex min-w-0 cursor-pointer rounded-lg border border-line bg-card p-1 text-ink hover:bg-hover has-checked:border-ink has-checked:ring-1 has-checked:ring-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-ink"
          >
            <input
              type="radio"
              name={group}
              // Scroll margin: scrolled into view in the sheet, the label's focus ring shows whole.
              className="absolute inset-0 m-0 scroll-m-2 cursor-pointer appearance-none opacity-0"
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            {option.tile}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Text set the way these Reading settings would set a Book's: a chapter
 * heading and two justified paragraphs in the chosen theme, typeface, size and
 * line spacing. Decorative, so one labelled image to assistive technology.
 */
export function ReadingSample({ settings }: { settings: ReadingSettings }) {
  const style: CSSProperties = {
    ...typeStyleOf(settings),
    lineHeight: lineHeightOf(settings.lineSpacing),
  };
  return (
    <div
      role="img"
      aria-label={t("settings.sample")}
      {...readerThemeProps(settings.theme)}
      style={style}
      className="flex min-w-0 flex-col gap-[0.9em] rounded-sm bg-reader-page px-[clamp(20px,5vw,56px)] pt-[clamp(28px,5vw,56px)] pb-[clamp(32px,6vw,72px)] text-ink shadow-reader-page"
    >
      <span className="block text-[1.5em] leading-tight font-bold">
        {t("settings.sample.heading")}
      </span>
      {(["settings.sample.paragraph1", "settings.sample.paragraph2"] as const).map((key) => (
        <p key={key} className="m-0 text-justify hyphens-auto">
          {t(key)}
        </p>
      ))}
    </div>
  );
}

/** Decorative, so one labelled image to assistive technology. */
export function ReadingSampleLine({ settings }: { settings: ReadingSettings }) {
  return (
    <p
      role="img"
      aria-label={t("settings.sampleLine")}
      {...readerThemeProps(settings.theme)}
      style={typeStyleOf(settings)}
      className="m-0 rounded-xl border border-line bg-reader-page px-[18px] py-4 leading-[1.55] text-ink"
    >
      {t("settings.sampleLine.text")}
    </p>
  );
}

/** The chosen typeface and text size, for a sample of them. */
function typeStyleOf(settings: ReadingSettings): CSSProperties {
  return {
    fontFamily: `var(${typefaceToken(settings.typeface)})`,
    fontSize: `${settings.textSize}px`,
  };
}
