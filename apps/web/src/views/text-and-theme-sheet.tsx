import type { ReadingSettings } from "@margin/core";
import { useEffect, useRef } from "react";
import { t } from "../i18n/t";
import { ReadingSettingsControls, type SettingField } from "./reading-settings-controls";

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
 * changes. Non-modal, so the text stays in view and keeps reflowing behind it.
 * Escape or Close shuts it and returns focus to what opened it.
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
  const sheet = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const opener = document.activeElement;
    sheet.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={sheet}
      id={id}
      open
      aria-labelledby={`${id}-title`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-x-0 top-auto bottom-0 z-20 m-0 mx-auto flex max-h-[min(78dvh,640px)] w-full max-w-[460px] flex-col overflow-y-auto rounded-t-sheet border border-b-0 border-line bg-card p-0 text-ink shadow-[0_-8px_32px_rgb(26_23_20/0.18)] motion-safe:animate-[sheet-in_var(--motion-toast)_ease-out]"
    >
      <div className="sticky top-0 z-[1] flex items-center justify-between gap-3 bg-card px-5 pt-4 pb-2">
        <h2 id={`${id}-title`} className="m-0 font-display text-lg font-semibold">
          {t("reader.textAndTheme")}
        </h2>
        <button
          type="button"
          aria-label={t("reader.closeTextAndTheme")}
          className="flex size-11 items-center justify-center rounded-lg text-ink hover:bg-hover"
          onClick={onClose}
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <div className="px-5 pb-6">
        <ReadingSettingsControls
          fields={FIELDS}
          settings={settings}
          onChange={onChange}
          reducedMotion={reducedMotion}
        />
      </div>
    </dialog>
  );
}
