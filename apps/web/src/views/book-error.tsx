import type { Book } from "@margin/core";
import { Button, buttonVariants, cn, Toast, ToastDetail } from "@margin/ui";
import { useEffect, useRef, useState, type Ref } from "react";
import { Link } from "react-router";
import { t } from "../i18n/t";
import type { MessageKey } from "../i18n/en";
import { useLibrary } from "../library-context";
import { Cover } from "./cover";

/**
 * Why the reader couldn't show a Book: the Library's reasons, a file that won't
 * render, or storage that failed while opening it. When Margin knows which Book
 * it is, the Book comes with the reason.
 */
export type BookProblem =
  /** No Book with that id in the library. */
  | { reason: "not-found" }
  /** Storage failed while opening the Book. */
  | { reason: "unreadable" }
  /** The Book's file is gone from this Device, or won't lay out. */
  | { reason: "missing-file" | "damaged"; book: Book };

const REASON: Record<BookProblem["reason"], MessageKey> = {
  "not-found": "bookError.notFound",
  "missing-file": "bookError.missingFile",
  damaged: "bookError.damaged",
  unreadable: "bookError.unreadable",
};

/** How Remove from library is going. */
type Removal = "idle" | "removing" | "removed";

/**
 * DesktopStateError for a Book: what went wrong, the way back to the library,
 * and, when the Book is known, its cover and Remove from library.
 */
export function BookError({ problem }: { problem: BookProblem }) {
  const book = "book" in problem ? problem.book : null;
  return (
    <div className="flex min-h-dvh flex-col bg-paper-2 text-ink">
      <header className="flex min-h-16 shrink-0 items-center border-b border-line bg-paper px-4 py-2.5">
        <Link
          to="/library"
          className="flex h-11 items-center gap-1.5 rounded-full pr-3.5 pl-2 text-[15px] font-semibold text-ink no-underline hover:bg-hover"
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 5l-7 7 7 7" />
          </svg>
          {t("reader.library")}
        </Link>
      </header>
      <main className="flex flex-1 justify-center px-[clamp(16px,4vw,56px)] py-16">
        {book ? (
          <KnownBookError book={book} reason={REASON[problem.reason]} />
        ) : (
          <div className="flex w-[min(100%,640px)] flex-col gap-3.5 self-center">
            <ErrorAlert heading={t("bookError.title")} reason={t(REASON[problem.reason])} />
            <div className="mt-5">
              <BackToLibrary />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function KnownBookError({ book, reason }: { book: Book; reason: MessageKey }) {
  const { library } = useLibrary();
  const [removal, setRemoval] = useState<Removal>("idle");
  const back = useRef<HTMLAnchorElement>(null);

  // Remove leaves with the Book; focus moves to the way out instead of the page's start.
  useEffect(() => {
    if (removal === "removed") back.current?.focus();
  }, [removal]);

  function remove() {
    setRemoval("removing");
    library
      .remove(book.id)
      .then(() => setRemoval("removed"))
      .catch((error: unknown) => {
        // Nothing was removed: Remove stays, to try again.
        reportError(error);
        setRemoval("idle");
      });
  }

  return (
    <div className="flex w-[min(100%,1040px)] flex-wrap items-center gap-x-[72px] gap-y-12">
      {/* The Book's cover beside the dashed slot of the page Margin couldn't lay out. */}
      <div aria-hidden="true" className="relative aspect-[380/400] w-full max-w-[380px]">
        <div className="absolute top-[5%] left-[39.5%] h-[82.5%] w-[57.9%] rounded border-2 border-dashed border-line-drop bg-paper" />
        <div
          className={cn(
            "absolute top-[10%] left-[5.3%] w-[52.6%] -rotate-4 transition-opacity duration-(--motion-press) motion-reduce:transition-none",
            removal === "removed" ? "opacity-35" : "opacity-70",
          )}
        >
          <Cover book={book} />
        </div>
      </div>
      <div className="flex min-w-0 flex-[1_1_400px] flex-col gap-3.5">
        <ErrorAlert heading={t("bookError.namedTitle", { title: book.title })} reason={t(reason)} />
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <BackToLibrary ref={back} />
          {removal === "removed" ? null : (
            <Button
              variant="danger-text"
              className="h-14"
              disabled={removal === "removing"}
              onClick={remove}
            >
              {t("bookError.remove")}
            </Button>
          )}
        </div>
        <Toast className="mt-2">
          {removal === "removed" ? (
            <>
              <span>{t("bookError.removed", { title: book.title })}</span>
              <ToastDetail>{t("bookError.removedDetail")}</ToastDetail>
            </>
          ) : null}
        </Toast>
      </div>
    </div>
  );
}

/** The heading and reason, announced together. */
function ErrorAlert({ heading, reason }: { heading: string; reason: string }) {
  return (
    <div role="alert" className="flex flex-col gap-3.5">
      <h1 className="m-0 font-display text-[clamp(36px,5vw,52px)] leading-none font-extrabold tracking-[-0.03em] text-balance [overflow-wrap:break-word]">
        {heading}
      </h1>
      <p className="m-0 max-w-[520px] text-lg leading-normal text-ink-2">{reason}</p>
    </div>
  );
}

function BackToLibrary({ ref }: { ref?: Ref<HTMLAnchorElement> }) {
  return (
    <Link
      ref={ref}
      to="/library"
      className={buttonVariants({ size: "hand", className: "no-underline" })}
    >
      {t("reader.back")}
    </Link>
  );
}
