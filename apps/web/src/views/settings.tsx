import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import { usePrefersReducedMotion } from "../reading-style";
import { AppShell } from "./app-shell";
import { ReadingSample, ReadingSettingsControls } from "./reading-settings-controls";

/** `/settings`: the Reading settings every Book opens with, with a live sample. */
export function SettingsView() {
  const { readingSettings, changeReadingSettings } = useLibrary();
  const reducedMotion = usePrefersReducedMotion();
  return (
    <AppShell>
      <h1 className="m-0 font-display text-[clamp(30px,4vw,40px)] leading-tight font-extrabold tracking-[-0.02em]">
        {t("settings.title")}
      </h1>
      <section aria-labelledby="reading-defaults" className="flex max-w-[640px] flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 id="reading-defaults" className="m-0 font-display text-xl font-semibold">
            {t("settings.readingDefaults")}
          </h2>
          <p className="m-0 text-[15px] text-ink-2">{t("settings.readingDefaults.body")}</p>
        </div>
        <figure aria-label={t("settings.sample")} className="m-0">
          <ReadingSample settings={readingSettings}>{t("settings.sample.text")}</ReadingSample>
        </figure>
        <ReadingSettingsControls
          fields={["theme", "typeface", "textSize"]}
          settings={readingSettings}
          onChange={changeReadingSettings}
          reducedMotion={reducedMotion}
        />
      </section>
    </AppShell>
  );
}
