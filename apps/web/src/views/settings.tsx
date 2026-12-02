import { t } from "../i18n/t";
import { useLibraryLoad, type LibraryState } from "../library-context";
import { usePrefersReducedMotion } from "../reading-style";
import { AppShell } from "./app-shell";
import { LibraryLoadError } from "./library-load-error";
import { ReadingSample, ReadingSettingsControls } from "./reading-settings-controls";

/**
 * `/settings`: the Reading settings every Book opens with, with a live sample.
 * The library error offers Settings, so when the library failed to open the
 * error shows here too.
 */
export function SettingsView() {
  const load = useLibraryLoad();
  return (
    <AppShell>
      <h1 className="m-0 font-display text-[clamp(30px,4vw,40px)] leading-tight font-extrabold tracking-[-0.02em]">
        {t("settings.title")}
      </h1>
      {load.status === "open" ? (
        <ReadingDefaults
          readingSettings={load.library.readingSettings}
          changeReadingSettings={load.library.changeReadingSettings}
        />
      ) : (
        <LibraryLoadError failure={load.failure} level={2} openSettings={false} />
      )}
    </AppShell>
  );
}

function ReadingDefaults({
  readingSettings,
  changeReadingSettings,
}: Pick<LibraryState, "readingSettings" | "changeReadingSettings">) {
  const reducedMotion = usePrefersReducedMotion();
  return (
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
  );
}
