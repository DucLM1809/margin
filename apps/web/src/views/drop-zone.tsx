import { EPUB_FILE_ACCEPT } from "@margin/epub";
import { Button, cn, type ButtonProps } from "@margin/ui";
import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { t, tPlural } from "../i18n/t";
import { useLibrary } from "../library-context";

const IMPORT_PATH = "/import";

/** What the import view is told when it is opened by a drop or a pick. */
interface ImportRouteState {
  /** Names of the files left out for not being EPUBs. */
  leftOut: string[];
}

/** Read what a drop zone passed to the import view, if anything. */
export function parseImportRouteState(state: unknown): ImportRouteState {
  if (typeof state !== "object" || state === null || !("leftOut" in state)) {
    return { leftOut: [] };
  }
  const { leftOut } = state;
  if (!Array.isArray(leftOut)) return { leftOut: [] };
  return { leftOut: leftOut.filter((name): name is string => typeof name === "string") };
}

/** Whether a file looks like an EPUB by its name or type; the import queue checks its bytes. */
function isEpubFile(file: File): boolean {
  return file.name.toLowerCase().endsWith(".epub") || file.type === "application/epub+zip";
}

/**
 * Queue the EPUBs among some files and show the import queue. Returns the
 * names of the files left out for not being EPUBs.
 */
function useImport(): (files: readonly File[]) => string[] {
  const { importFiles } = useLibrary();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return (files) => {
    const epubs = files.filter((file) => isEpubFile(file));
    const leftOut = files.filter((file) => !isEpubFile(file)).map((file) => file.name);
    if (epubs.length === 0) return leftOut;
    // Failures show in the queue; the promise has nothing more to say.
    void importFiles(epubs).catch(() => {});
    if (pathname !== IMPORT_PATH) {
      void navigate(IMPORT_PATH, { state: { leftOut } satisfies ImportRouteState });
    }
    return leftOut;
  };
}

/**
 * Takes .epub files dropped anywhere on it, or chosen with its "Choose files"
 * picker, and queues them for import. Other files are left out with a message.
 */
export function DropZone({
  labelledBy,
  initialLeftOut = [],
  chooseVariant,
  className,
  children,
}: {
  /** Id of the heading that names the drop zone. */
  labelledBy: string;
  /** How "Choose files" is drawn: ink by default, outline beside an ink main action. */
  chooseVariant?: ButtonProps["variant"];
  /** Files already left out by the drop that opened this view. */
  initialLeftOut?: readonly string[];
  className?: string;
  /** Heading and words shown above the "Choose files" button. */
  children: ReactNode;
}) {
  const startImport = useImport();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [leftOut, setLeftOut] = useState<readonly string[]>(initialLeftOut);

  function take(files: readonly File[]) {
    if (files.length === 0) return;
    setLeftOut(startImport(files));
  }

  function onDragOver(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLElement>) {
    // Moving onto a child element isn't leaving the zone.
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    setDragging(false);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDragging(false);
    take([...event.dataTransfer.files]);
  }

  return (
    <section
      aria-labelledby={labelledBy}
      data-dragging={dragging || undefined}
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn(
        "flex flex-col items-center gap-6 rounded-2xl border-2 border-dashed border-line-drop bg-card px-[clamp(20px,4vw,56px)] py-9 text-center data-dragging:border-orange data-dragging:bg-orange-tint",
        className,
      )}
    >
      {children}
      <div className="flex flex-col items-center gap-3">
        <input
          ref={input}
          type="file"
          accept={EPUB_FILE_ACCEPT}
          multiple
          hidden
          onChange={(event) => {
            const files = [...(event.currentTarget.files ?? [])];
            // Let the same files be chosen again.
            event.currentTarget.value = "";
            take(files);
          }}
        />
        <Button variant={chooseVariant} onClick={() => input.current?.click()}>
          {t("import.chooseFiles")}
        </Button>
        <LeftOut names={leftOut} />
      </div>
    </section>
  );
}

function LeftOut({ names }: { names: readonly string[] }) {
  const [first] = names;
  if (first === undefined) return null;
  return (
    <p role="alert" className="m-0 max-w-[460px] text-sm font-semibold text-danger">
      {tPlural(
        { key: "import.leftOut", count: names.length },
        { file: first, count: names.length },
      )}
    </p>
  );
}
