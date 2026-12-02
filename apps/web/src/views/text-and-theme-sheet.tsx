import type { ReadingSettings } from "@margin/core";
import { t } from "../i18n/t";
import { ReadingSettingsControls, type SettingField } from "./reading-settings-controls";
import { Sheet } from "./sheet";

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
 * changes, so the text keeps reflowing behind it.
 */
export function TextAndThemeSheet({
  id,
  settings,
  onChange,
  reducedMotion,
  onClose,
}: {
  id: string;
  settings: ReadingSettings;
  onChange: (settings: ReadingSettings) => void;
  reducedMotion: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet
      id={id}
      title={t("reader.textAndTheme")}
      closeLabel={t("reader.closeTextAndTheme")}
      initialFocus="input:checked"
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
