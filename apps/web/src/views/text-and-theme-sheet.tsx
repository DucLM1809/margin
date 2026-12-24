import type { ReadingBook, ReadingSettings } from "@margin/core";
import { BottomSheet } from "@margin/ui";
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

/** A PDF's pages are fixed: only what is around them and how they turn can change. */
const PDF_FIELDS: readonly SettingField[] = ["theme", "pageTurn"];

/**
 * The Text & theme sheet: every Reading setting that applies to the Book's
 * kind, applied to it as it changes, so the text keeps reflowing behind it. A popover under its toggle
 * on wide windows, a bottom sheet below that, and on phones (ReaderType) the
 * modal bottom sheet over a scrim.
 */
export function TextAndThemeSheet({
  id,
  placement,
  bookKind,
  settings,
  onChange,
  reducedMotion,
  onClose,
}: {
  id: string;
  placement: Extract<SheetPlacement, "popover" | "bottom"> | "phone";
  bookKind: ReadingBook["kind"];
  settings: ReadingSettings;
  onChange: (settings: ReadingSettings) => void;
  reducedMotion: boolean;
  onClose: () => void;
}) {
  const controls = (
    <ReadingSettingsControls
      fields={bookKind === "pdf" ? PDF_FIELDS : FIELDS}
      curlShowsAsFade={bookKind === "pdf"}
      settings={settings}
      onChange={onChange}
      reducedMotion={reducedMotion}
    />
  );
  if (placement === "phone") {
    return (
      <BottomSheet
        id={id}
        title={t("reader.textAndTheme")}
        closeLabel={t("reader.closeTextAndTheme")}
        onClose={onClose}
      >
        <div className="px-1">{controls}</div>
      </BottomSheet>
    );
  }
  return (
    <Sheet
      id={id}
      placement={placement}
      title={t("reader.textAndTheme")}
      closeLabel={t("reader.closeTextAndTheme")}
      initialFocus={FIRST_SETTING_CONTROL}
      onClose={onClose}
    >
      {controls}
    </Sheet>
  );
}
