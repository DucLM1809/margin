import type { ImportFailure, QueuedImport } from "@margin/core";
import { Button, buttonVariants, cn, ProgressBar } from "@margin/ui";
import { Link, useLocation } from "react-router";
import type { MessageKey } from "../i18n/en";
import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import { AppShell } from "./app-shell";
import { DropZone, parseImportRouteState } from "./drop-zone";
import { Underline } from "./underline";

const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });
const plural = new Intl.PluralRules("en");

/** The import queue: each file's state, a summary, and a drop zone for more. */
export function ImportView() {
  const { imports } = useLibrary();
  const { leftOut } = parseImportRouteState(useLocation().state);
  const added = imports.filter((item) => item.status === "added").length;

  return (
    <AppShell>
      <header className="flex flex-col">
        <h1 className="m-0 font-display text-[clamp(44px,7vw,60px)] leading-[0.95] font-extrabold tracking-[-0.03em]">
          {t("import.title")}
        </h1>
        <Underline width={130} />
      </header>

      <DropZone labelledBy="import-drop-heading" initialLeftOut={leftOut}>
        <div className="flex flex-col items-center gap-2">
          <h2
            id="import-drop-heading"
            className="m-0 font-display text-[clamp(24px,3.4vw,30px)] font-extrabold tracking-[-0.02em]"
          >
            {t("import.dropTitle")}
          </h2>
          <p className="m-0 max-w-[460px] text-base leading-normal text-ink-2">
            {t("import.dropBody")}
          </p>
        </div>
      </DropZone>

      {imports.length > 0 ? (
        <section aria-labelledby="import-queue-heading" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
            <h2
              id="import-queue-heading"
              className="m-0 font-display text-xl font-extrabold tracking-[-0.015em]"
            >
              {t("import.queue")}
            </h2>
            <p role="status" className="m-0 font-hand text-[22px] leading-none text-orange-ink">
              {t(
                plural.select(imports.length) === "one"
                  ? "import.summary.one"
                  : "import.summary.other",
                {
                  added,
                  total: imports.length,
                },
              )}
            </p>
          </div>
          <ul
            aria-labelledby="import-queue-heading"
            className="m-0 flex list-none flex-col divide-y divide-line rounded-xl border border-line bg-card p-0"
          >
            {imports.map((item) => (
              <li key={item.id}>
                <QueueRow item={item} />
              </li>
            ))}
          </ul>
          {added > 0 ? (
            <Link
              to="/library"
              className={cn(buttonVariants({ variant: "outline" }), "h-11 self-start no-underline")}
            >
              {t("import.toLibrary")}
            </Link>
          ) : null}
        </section>
      ) : null}
    </AppShell>
  );
}

function QueueRow({ item }: { item: QueuedImport }) {
  const { dismissImport } = useLibrary();
  return (
    <div className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 px-[clamp(14px,2vw,22px)] py-3">
      <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-1">
        <span id={`import-${item.id}`} className="truncate text-[15px] font-semibold">
          {item.file}
        </span>
        <QueueState item={item} />
      </div>
      {item.status === "failed" ? (
        <Button
          variant="text"
          className="h-11"
          aria-describedby={`import-${item.id}`}
          onClick={() => dismissImport(item.id)}
        >
          {t("import.remove")}
        </Button>
      ) : null}
    </div>
  );
}

function QueueState({ item }: { item: QueuedImport }) {
  switch (item.status) {
    case "waiting":
      return <span className="text-sm text-ink-2">{t("import.waiting")}</span>;
    case "reading":
      return (
        <span className="flex items-center gap-3">
          <span className="text-sm text-ink-2 tabular-nums">
            {t("import.reading", { percent: percent.format(item.fraction) })}
          </span>
          <ProgressBar
            value={item.fraction}
            label={t("import.readingProgress", { file: item.file })}
            className="max-w-[200px] flex-1"
          />
        </span>
      );
    case "added":
      return <span className="text-sm font-semibold text-forest">{t("import.added")}</span>;
    case "failed":
      return (
        <span className="text-sm font-semibold text-danger">{t(failureMessage(item.reason))}</span>
      );
    default: {
      const _exhaustive: never = item;
      return _exhaustive;
    }
  }
}

function failureMessage(reason: ImportFailure): MessageKey {
  switch (reason) {
    case "drm":
      return "import.failed.drm";
    case "damaged":
      return "import.failed.damaged";
    case "fixed-layout":
      return "import.failed.fixed-layout";
    case "not-epub":
      return "import.failed.not-epub";
    case "duplicate":
      return "import.failed.duplicate";
    case "unexpected":
      return "import.failed.unexpected";
    default: {
      const _exhaustive: never = reason;
      return _exhaustive;
    }
  }
}
