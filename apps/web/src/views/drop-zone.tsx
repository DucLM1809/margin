import { EPUB_FILE_ACCEPT } from "@margin/epub";
import { PDF_FILE_ACCEPT } from "@margin/pdf";
import { Button, cn, type ButtonProps } from "@margin/ui";
import { useRef, useState, type ComponentProps, type DragEvent, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { t, tPlural } from "../i18n/t";
import { useLibrary } from "../library-context";

const IMPORT_PATH = "/import";
const BOOK_FILE_ACCEPT = `${EPUB_FILE_ACCEPT},${PDF_FILE_ACCEPT}`;

/** What the import view is told when it is opened by a drop or a pick. */
interface ImportRouteState {
  /** Names of the files left out for not being EPUBs or PDFs. */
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

/** Whether a file looks like an EPUB or a PDF by its name or type; the import queue checks its bytes. */
function isBookFile(file: File): boolean {
  const name = file.name.toLowerCase();
  // The accept list's entries are extensions (".pdf") and media types.
  return BOOK_FILE_ACCEPT.split(",").some((accepted) =>
    accepted.startsWith(".") ? name.endsWith(accepted) : file.type === accepted,
  );
}

/**
 * Queue the EPUBs and PDFs among some files and show the import queue. Returns the
 * names of the files left out for not being EPUBs or PDFs.
 */
function useImport(): (files: readonly File[]) => string[] {
  const { importFiles } = useLibrary();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return (files) => {
    const bookFiles = files.filter((file) => isBookFile(file));
    const leftOut = files.filter((file) => !isBookFile(file)).map((file) => file.name);
    if (bookFiles.length === 0) return leftOut;
    // Failures show in the queue; the promise has nothing more to say.
    void importFiles(bookFiles).catch(() => {});
    if (pathname !== IMPORT_PATH) {
      void navigate(IMPORT_PATH, { state: { leftOut } satisfies ImportRouteState });
    }
    return leftOut;
  };
}

/** The drag-and-drop handlers to spread on the element that takes dropped files. */
type DropTargetProps = Pick<
  ComponentProps<"div">,
  "onDragEnter" | "onDragOver" | "onDragLeave" | "onDrop"
>;

/**
 * Take EPUB and PDF files dropped on an element, or handed over by a picker, and
 * queue them for import. Reports whether files are being dragged over the
 * element, and the names of the files left out for not being EPUBs or PDFs.
 */
export function useBookDrop(initialLeftOut: readonly string[] = []): {
  dragging: boolean;
  leftOut: readonly string[];
  take: (files: readonly File[]) => void;
  dropTarget: DropTargetProps;
} {
  const startImport = useImport();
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

  return {
    dragging,
    leftOut,
    take,
    dropTarget: { onDragEnter: onDragOver, onDragOver, onDragLeave, onDrop },
  };
}

/**
 * The system file picker for EPUB and PDF files: `picker` is its hidden input, to
 * put in the page, and `choose` opens it; chosen files go to `take`.
 */
export function useBookPicker(take: (files: readonly File[]) => void): {
  picker: ReactNode;
  choose: () => void;
} {
  const input = useRef<HTMLInputElement>(null);
  return {
    picker: (
      <input
        ref={input}
        type="file"
        accept={BOOK_FILE_ACCEPT}
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          // Let the same files be chosen again.
          event.currentTarget.value = "";
          take(files);
        }}
      />
    ),
    choose: () => input.current?.click(),
  };
}

/**
 * Takes EPUB and PDF files dropped anywhere on it, or chosen with its "Choose files"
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
  const { dragging, leftOut, take, dropTarget } = useBookDrop(initialLeftOut);
  const { picker, choose } = useBookPicker(take);

  return (
    <section
      aria-labelledby={labelledBy}
      data-dragging={dragging || undefined}
      {...dropTarget}
      className={cn(
        "flex flex-col items-center gap-6 rounded-2xl border-2 border-dashed border-line-drop bg-card px-[clamp(20px,4vw,56px)] py-9 text-center data-dragging:border-orange data-dragging:bg-orange-tint",
        className,
      )}
    >
      {children}
      <div className="flex flex-col items-center gap-3">
        {picker}
        <Button variant={chooseVariant} onClick={choose}>
          {t("import.chooseFiles")}
        </Button>
        <LeftOut names={leftOut} />
      </div>
    </section>
  );
}

/** Says which dropped or chosen files were left out for not being EPUBs or PDFs. */
export function LeftOut({ names, className }: { names: readonly string[]; className?: string }) {
  const [first] = names;
  if (first === undefined) return null;
  return (
    <p
      role="alert"
      className={cn("m-0 max-w-[460px] text-sm font-semibold text-danger", className)}
    >
      {tPlural(
        { key: "import.leftOut", count: names.length },
        { file: first, count: names.length },
      )}
    </p>
  );
}
