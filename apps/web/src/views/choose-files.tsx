import type { ImportOutcome } from "@margin/core";
import { EPUB_FILE_ACCEPT } from "@margin/epub";
import { Button } from "@margin/ui";
import { useRef, useState } from "react";
import { t } from "../i18n/t";
import { useLibrary } from "../library-context";

/** "Choose files": a picker filtered to .epub that imports the chosen file. */
export function ChooseFiles() {
  const { importFiles } = useLibrary();
  const input = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function onChoose(files: FileList | null) {
    const chosen = [...(files ?? [])];
    // Let the same file be chosen again after a failure.
    if (input.current) input.current.value = "";
    if (chosen.length === 0) return;
    setAdding(true);
    setProblem(null);
    try {
      const failed = (await importFiles(chosen)).find((outcome) => outcome.status === "failed");
      setProblem(failed ? failureMessage(failed) : null);
    } catch {
      setProblem(t("library.import.failed", { file: chosen[0]!.name }));
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <input
        ref={input}
        type="file"
        accept={EPUB_FILE_ACCEPT}
        hidden
        onChange={(event) => void onChoose(event.currentTarget.files)}
      />
      <Button disabled={adding} onClick={() => input.current?.click()}>
        {t("library.empty.chooseFiles")}
      </Button>
      <p role="status" className="m-0 text-sm text-ink-2">
        {adding ? t("library.import.adding") : null}
      </p>
      {problem ? (
        <p role="alert" className="m-0 text-sm font-semibold text-danger">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

function failureMessage(outcome: Extract<ImportOutcome, { status: "failed" }>): string {
  return outcome.reason === "duplicate"
    ? t("library.import.duplicate", { file: outcome.file })
    : t("library.import.failed", { file: outcome.file });
}
