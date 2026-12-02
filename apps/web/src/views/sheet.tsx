import { useEffect, useRef, type ReactNode } from "react";

/**
 * A reader sheet rising from the bottom edge. Non-modal, so the Book stays in
 * view behind it. On opening it focuses the first element matching
 * `initialFocus`; Escape or Close shuts it and returns focus to what opened it.
 */
export function Sheet({
  id,
  title,
  closeLabel,
  initialFocus,
  onClose,
  children,
}: {
  id: string;
  title: string;
  closeLabel: string;
  /** CSS selector for what to focus on opening; the Close button when nothing matches. */
  initialFocus: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = document.activeElement;
    const target = sheet.current?.querySelector<HTMLElement>(initialFocus) ?? close.current;
    target?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
    // Focus moves once, when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initialFocus only matters on opening.
  }, []);

  return (
    <dialog
      ref={sheet}
      id={id}
      open
      aria-labelledby={`${id}-title`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-x-0 top-auto bottom-0 z-20 m-0 mx-auto flex max-h-[min(78dvh,640px)] w-full max-w-[460px] flex-col overflow-y-auto rounded-t-sheet border border-b-0 border-line bg-card p-0 text-ink shadow-[0_-8px_32px_rgb(26_23_20/0.18)] motion-safe:animate-[sheet-in_var(--motion-toast)_ease-out]"
    >
      <div className="sticky top-0 z-[1] flex items-center justify-between gap-3 bg-card px-5 pt-4 pb-2">
        <h2 id={`${id}-title`} className="m-0 font-display text-lg font-semibold">
          {title}
        </h2>
        <button
          ref={close}
          type="button"
          aria-label={closeLabel}
          className="flex size-11 items-center justify-center rounded-lg text-ink hover:bg-hover"
          onClick={onClose}
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <div className="px-5 pb-6">{children}</div>
    </dialog>
  );
}
