import type { ReadingSettings } from "@margin/core";
import { t } from "../i18n/t";
import {
  FIRST_SETTING_CONTROL,
  ReadingSettingsControls,
  type SettingField,
} from "./reading-settings-controls";
import { Sheet, type SheetPlacement } from "./sheet";

const FIELDS: readonly SettingField[] = [
  "textSize",
  "typeface",
  "theme",
  "lineSpacing",
  "margins",
  "pageTurn",
];

/**
 * The Text & theme sheet: every Reading setting, applied to the Book as it
 * changes, so the text keeps reflowing behind it. A popover under its toggle
 * on wide windows, a bottom sheet below that.
 */
export function TextAndThemeSheet({
  id,
  placement,
  settings,
  onChange,
  reducedMotion,
  onClose,
}: {
  id: string;
  placement: Extract<SheetPlacement, "popover" | "bottom">;
  settings: ReadingSettings;
  onChange: (settings: ReadingSettings) => void;
  reducedMotion: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet
      id={id}
      placement={placement}
      title={t("reader.textAndTheme")}
      closeLabel={t("reader.closeTextAndTheme")}
      initialFocus={FIRST_SETTING_CONTROL}
      onClose={onClose}
    >
      <ReadingSettingsControls
        fields={FIELDS}
        settings={settings}
        onChange={onChange}
        reducedMotion={reducedMotion}
      />
    </Sheet>
  );
}
