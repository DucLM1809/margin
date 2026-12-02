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
import { cn } from "@margin/ui";
import { useId, type CSSProperties, type ReactNode } from "react";
import { t } from "../i18n/t";
import { readerThemeProps, typefaceToken } from "../reading-style";

/** A Reading setting the controls can show. */
export type SettingField = keyof ReadingSettings;

/**
 * Radio groups for Reading settings; each change applies at once through
 * `onChange`. Under reduced motion the Page turn shows None and can't change.
 */
export function ReadingSettingsControls({
  fields,
  settings,
  onChange,
  reducedMotion,
}: {
  fields: readonly SettingField[];
  settings: ReadingSettings;
  onChange: (settings: ReadingSettings) => void;
  reducedMotion: boolean;
}) {
  return (
    <div className="flex flex-col gap-5">
      {fields.map((field) => (
        <Field
          key={field}
          field={field}
          settings={settings}
          onChange={onChange}
          reducedMotion={reducedMotion}
        />
      ))}
    </div>
  );
}

function Field({
  field,
  settings,
  onChange,
  reducedMotion,
}: {
  field: SettingField;
  settings: ReadingSettings;
  onChange: (settings: ReadingSettings) => void;
  reducedMotion: boolean;
}) {
  switch (field) {
    case "textSize":
      return (
        <Choices
          legend={t("settings.textSize")}
          options={TEXT_SIZES.map((size) => ({
            value: size,
            label: <span className="tabular-nums">{size}</span>,
            name: t("settings.textSize.option", { size }),
          }))}
          checked={settings.textSize}
          onPick={(textSize) => onChange({ ...settings, textSize })}
          dense
        />
      );
    case "typeface":
      return (
        <Choices
          legend={t("settings.typeface")}
          options={TYPEFACES.map((typeface) => ({
            value: typeface,
            label: (
              <span style={{ fontFamily: `var(${typefaceToken(typeface)})` }}>
                {t(`settings.typeface.${typeface}`)}
              </span>
            ),
          }))}
          checked={settings.typeface}
          onPick={(typeface) => onChange({ ...settings, typeface })}
        />
      );
    case "theme":
      return (
        <Choices
          legend={t("settings.theme")}
          options={READER_THEMES.map((theme) => ({
            value: theme,
            label: (
              <span className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  {...readerThemeProps(theme)}
                  className="size-4 rounded-full border border-line bg-(--reader-bg)"
                />
                {t(`settings.theme.${theme}`)}
              </span>
            ),
          }))}
          checked={settings.theme}
          onPick={(theme) => onChange({ ...settings, theme })}
        />
      );
    case "lineSpacing":
      return (
        <Choices
          legend={t("settings.lineSpacing")}
          options={LINE_SPACINGS.map((lineSpacing) => ({
            value: lineSpacing,
            label: t(`settings.lineSpacing.${lineSpacing}`),
          }))}
          checked={settings.lineSpacing}
          onPick={(lineSpacing) => onChange({ ...settings, lineSpacing })}
        />
      );
    case "margins":
      return (
        <Choices
          legend={t("settings.margins")}
          options={MARGINS.map((margins) => ({
            value: margins,
            label: t(`settings.margins.${margins}`),
          }))}
          checked={settings.margins}
          onPick={(margins) => onChange({ ...settings, margins })}
        />
      );
    case "pageTurn":
      return (
        <Choices
          legend={t("settings.pageTurn")}
          options={PAGE_TURN_STYLES.map((pageTurn) => ({
            value: pageTurn,
            label: t(`settings.pageTurn.${pageTurn}`),
          }))}
          checked={reducedMotion ? "none" : settings.pageTurn}
          onPick={(pageTurn) => onChange({ ...settings, pageTurn })}
          disabled={reducedMotion}
          note={reducedMotion ? t("settings.pageTurn.reducedMotion") : null}
        />
      );
    default: {
      const _exhaustive: never = field;
      return _exhaustive;
    }
  }
}

const OPTION =
  "relative flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md px-2 text-center text-[15px] font-medium text-ink hover:bg-hover has-checked:bg-ink has-checked:font-bold has-checked:text-on-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink has-disabled:cursor-not-allowed has-disabled:hover:bg-transparent has-disabled:has-checked:hover:bg-ink";

/** One setting as a row of radio buttons. */
function Choices<T extends string | number>({
  legend,
  options,
  checked,
  onPick,
  dense = false,
  disabled = false,
  note = null,
}: {
  legend: string;
  options: readonly { value: T; label: ReactNode; name?: string }[];
  checked: T;
  onPick: (value: T) => void;
  dense?: boolean;
  disabled?: boolean;
  note?: string | null;
}) {
  const group = useId();
  const noteId = `${group}-note`;
  return (
    <fieldset
      disabled={disabled}
      aria-describedby={note ? noteId : undefined}
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      <legend className="mb-2 p-0 text-sm font-bold text-ink-2">{legend}</legend>
      <div
        className={cn(
          "flex gap-1 rounded-lg border border-line bg-card p-1",
          dense ? "flex-nowrap" : "flex-wrap",
        )}
      >
        {options.map((option) => (
          <label key={String(option.value)} className={cn(OPTION, dense && "min-w-0 px-0")}>
            <input
              type="radio"
              name={group}
              aria-label={option.name}
              // Scroll margin: scrolled into view in the sheet, the label's focus ring shows whole.
              className="absolute inset-0 m-0 scroll-m-2 cursor-pointer appearance-none rounded-md opacity-0 disabled:cursor-not-allowed"
              checked={option.value === checked}
              onChange={() => onPick(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
      {note ? (
        <p id={noteId} className="m-0 text-sm text-ink-2">
          {note}
        </p>
      ) : null}
    </fieldset>
  );
}

/** A paragraph set the way Reading settings would set a Book's text. */
export function ReadingSample({
  settings,
  children,
}: {
  settings: ReadingSettings;
  children: ReactNode;
}) {
  const style: CSSProperties = {
    fontFamily: `var(${typefaceToken(settings.typeface)})`,
    fontSize: `${settings.textSize}px`,
    lineHeight: lineHeightOf(settings.lineSpacing),
  };
  return (
    <div
      {...readerThemeProps(settings.theme)}
      className="rounded-xl border border-line bg-(--reader-bg) px-[clamp(16px,4vw,40px)] py-6 text-ink"
    >
      <p className="m-0" style={style}>
        {children}
      </p>
    </div>
  );
}
