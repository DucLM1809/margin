import { BottomSheet, cn } from "@margin/ui";
import { t } from "../i18n/t";
import { LeftOut, useBookDrop, useBookPicker } from "./drop-zone";

/**
 * The phone artboards' ways to add books (Main's Add books sheet,
 * LibraryEmpty): Choose EPUB or PDF files, which opens the picker, over the note
 * that Books stay on this device. Folder import and OPDS stay hidden, as on
 * desktop. Files dropped on it are taken too, for a narrow desktop window.
 */
export function AddBooksOptions({ className }: { className?: string }) {
  const { dragging, leftOut, take, dropTarget } = useBookDrop();
  const { picker, choose } = useBookPicker(take);
  return (
    <div
      {...dropTarget}
      data-dragging={dragging || undefined}
      className={cn(
        "flex flex-col gap-1 rounded-xl outline-2 outline-offset-4 outline-transparent data-dragging:outline-orange data-dragging:outline-dashed",
        className,
      )}
    >
      {picker}
      <button
        type="button"
        onClick={choose}
        className="-mx-2 flex min-h-[70px] items-center gap-3.5 rounded-xl px-2 py-2.5 text-left text-ink hover:bg-hover"
      >
        <span
          aria-hidden="true"
          className="flex size-[46px] shrink-0 items-center justify-center rounded-[12px] bg-hl-blush"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          >
            <path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z" />
            <path d="M14 3v4h4" />
          </svg>
        </span>
        <span className="flex flex-col gap-0.5">
          <span className="text-base font-bold">{t("import.chooseBookFiles")}</span>
          <span className="text-sm text-ink-2">{t("import.chooseBookFiles.detail")}</span>
        </span>
      </button>
      <LeftOut names={leftOut} className="mt-1" />
      <p className="m-0 mt-2.5 font-hand text-[19px] leading-[1.3] text-orange-ink">
        {t("import.onDevice")}
      </p>
    </div>
  );
}

/** Main's Add books sheet, rising from the bottom of the phone library. */
export function AddBooksSheet({ id, onClose }: { id: string; onClose: () => void }) {
  return (
    <BottomSheet
      id={id}
      title={t("library.addBooks")}
      closeLabel={t("library.addBooks.close")}
      onClose={onClose}
    >
      <AddBooksOptions className="px-2" />
    </BottomSheet>
  );
}
