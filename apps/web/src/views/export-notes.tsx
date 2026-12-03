import type { ExportScope } from "@margin/core";
import { Button, cn, Toast } from "@margin/ui";
import { useId } from "react";
import { t, tPlural } from "../i18n/t";
import { useLibrary } from "../library-context";
import { saveTextFile } from "../save-file";
import { useToast } from "../use-toast";

/**
 * Export the Highlights and Notes in `scope` as a Markdown file, confirmed in
 * a Toast. Disabled, with a hint, when there are none; disabled while they
 * are still being counted.
 */
export function ExportNotesButton({
  scope,
  label,
  highlightCount,
  className,
}: {
  scope: ExportScope;
  label: string;
  /** How many Highlights `scope` holds, or null while they are being counted. */
  highlightCount: number | null;
  className?: string;
}) {
  const { library } = useLibrary();
  const [toast, setToast] = useToast();
  const hintId = useId();
  const nothing = highlightCount === 0;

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
        disabled={highlightCount === null || nothing}
        aria-describedby={nothing ? hintId : undefined}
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
        {label}
      </Button>
      {nothing ? (
        <p id={hintId} className="m-0 text-sm text-ink-2">
          {t("export.nothing")}
        </p>
      ) : null}
      <Toast className="pointer-events-none fixed inset-x-0 bottom-6 z-30 flex justify-center px-4">
        {toast}
      </Toast>
    </div>
  );
}
