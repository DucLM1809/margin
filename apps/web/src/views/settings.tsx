import type { Library } from "@margin/core";
import { useEffect, useState } from "react";
import { t } from "../i18n/t";
import { useLibraryLoad, type LibraryState } from "../library-context";
import { usePrefersReducedMotion } from "../reading-style";
import { AppShell, TITLE_HEADING } from "./app-shell";
import { ExportNotesButton } from "./export-notes";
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
      <h1 className={TITLE_HEADING}>{t("settings.title")}</h1>
      {load.status === "open" ? (
        <>
          <ReadingDefaults
            readingSettings={load.state.readingSettings}
            changeReadingSettings={load.state.changeReadingSettings}
          />
          <YourNotes library={load.state.library} />
        </>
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
    // The controls in one column, the sample beside them on a wide window (Tailwind's
    // xl, 1,280 px), below them on a narrower one.
    <section
      aria-labelledby="reading-defaults"
      className="grid grid-cols-1 items-start gap-x-[clamp(32px,5vw,72px)] gap-y-8 xl:grid-cols-[minmax(320px,460px)_minmax(0,1fr)]"
    >
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h2
            id="reading-defaults"
            className="m-0 font-display text-[30px] leading-tight font-extrabold tracking-[-0.02em]"
          >
            {t("settings.readingDefaults")}
          </h2>
          <p className="m-0 text-[15px] text-ink-2">{t("settings.readingDefaults.body")}</p>
        </div>
        <ReadingSettingsControls
          fields={["theme", "typeface", "textSize"]}
          settings={readingSettings}
          onChange={changeReadingSettings}
          reducedMotion={reducedMotion}
        />
      </div>
      <ReadingSample settings={readingSettings} />
    </section>
  );
}

/** The "Your notes" section: Export every Book's Highlights and Notes (SET-02). */
function YourNotes({ library }: { library: Library }) {
  // Null while the Highlights are being counted, or when they couldn't be.
  const [highlightCount, setHighlightCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    library
      .highlightsByBook()
      .then((groups) => {
        if (cancelled) return;
        setHighlightCount(groups.reduce((count, { highlights }) => count + highlights.length, 0));
      })
      .catch((error: unknown) => reportError(error));
    return () => {
      cancelled = true;
    };
  }, [library]);

  return (
    <section aria-labelledby="your-notes" className="flex max-w-[460px] flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <h2
          id="your-notes"
          className="m-0 font-display text-[30px] leading-tight font-extrabold tracking-[-0.02em]"
        >
          {t("settings.yourNotes")}
        </h2>
        <p className="m-0 text-[15px] text-ink-2">{t("settings.yourNotes.body")}</p>
      </div>
      <ExportNotesButton
        scope={{ kind: "all" }}
        label={t("export.allAsMarkdown")}
        highlightCount={highlightCount}
      />
    </section>
  );
}
