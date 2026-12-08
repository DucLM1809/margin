import { highlightCount, type ExportScope, type HighlightGroup } from "@margin/core";
import { Button, cn, Toast } from "@margin/ui";
import { useId } from "react";
import { t, tPlural } from "../i18n/t";
import { useLibrary } from "../library-context";
import { saveTextFile } from "../save-file";
import { FLOATING_TOAST, useToast } from "../use-toast";

/**
 * Whether there is anything to Export: Highlights still being counted, none,
 * or some.
 */
export type Exportable = "counting" | "none" | "some";

/** Whether some groups of Highlights hold any to Export. */
export function exportableIn(groups: readonly HighlightGroup[]): Exportable {
  return highlightCount(groups) === 0 ? "none" : "some";
}

/**
 * Export the Highlights and Notes in `scope` as a Markdown file, confirmed in
 * a Toast. Disabled, with a hint, when there are none; disabled while they
 * are still being counted.
 */
export function ExportNotesButton({
  scope,
  label,
  shortLabel,
  exportable,
  className,
  buttonClassName,
  hintClassName,
}: {
  scope: ExportScope;
  label: string;
  /** Shown instead of `label` (which stays the button's name, so it must start with this) on a phone, with a shorter hint. */
  shortLabel?: string;
  /** Whether `scope` holds any Highlights. */
  exportable: Exportable;
  className?: string;
  buttonClassName?: string;
  hintClassName?: string;
}) {
  const { library } = useLibrary();
  const [toast, setToast] = useToast();
  const hintId = useId();
  const empty = exportable === "none";

  const exportNotes = async () => {
    try {
      const exported = await library.exportNotes({ scope, date: new Date() });
      if (exported === null) {
        setToast(t("export.nothing"));
        return;
      }
      saveTextFile({ filename: exported.filename, text: exported.markdown, type: "text/markdown" });
      const count = exported.highlightCount;
      setToast(tPlural({ key: "export.saved", count }, { count }));
    } catch (error) {
      reportError(error);
      setToast(t("export.failed"));
    }
  };

  return (
    <div className={cn("flex flex-col items-start gap-1.5", className)}>
      <Button
        variant="outline"
        className={buttonClassName}
        aria-label={shortLabel === undefined ? undefined : label}
        disabled={exportable !== "some"}
        aria-describedby={empty ? hintId : undefined}
        onClick={() => void exportNotes()}
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
        </svg>
        {shortLabel ?? label}
      </Button>
      {empty ? (
        <p id={hintId} className={cn("m-0 text-sm text-ink-2", hintClassName)}>
          {t(shortLabel === undefined ? "export.nothing" : "export.nothing.short")}
        </p>
      ) : null}
      <Toast className={FLOATING_TOAST}>{toast}</Toast>
    </div>
  );
}
