import type { Book, OpenFailure } from "@margin/core";
import { Button, buttonVariants, cn, Toast, ToastDetail } from "@margin/ui";
import { useEffect, useRef, useState, type Ref } from "react";
import { Link } from "react-router";
import { t } from "../i18n/t";
import type { MessageKey } from "../i18n/en";
import { useLibrary } from "../library-context";
import { Cover } from "./cover";
import { useDesktopLayout } from "./app-shell";
import { BandBackLink } from "./band-back-link";
import { LibraryLink } from "./library-link";
import { ReloadMargin } from "./reload-margin";

/**
 * Why the reader couldn't show a Book: the Library's reasons, a file that won't
 * lay out, or storage that failed while opening it. When Margin knows which
 * Book it is, the Book comes with the reason.
 */
export type BookProblem =
  | OpenFailure
  /** The Book's file won't lay out. */
  | { status: "failed"; reason: "damaged"; book: Book }
  /** What shows the Book didn't load, or stopped: its file may be fine. */
  | { status: "failed"; reason: "engine-not-loaded" }
  /** Storage failed while opening the Book. */
  | { status: "failed"; reason: "unreadable" };

const REASON: Record<BookProblem["reason"], MessageKey> = {
  "not-found": "bookError.notFound",
  "missing-file": "bookError.missingFile",
  damaged: "bookError.damaged",
  unreadable: "bookError.unreadable",
  "engine-not-loaded": "bookError.engineNotLoaded",
  unsupported: "book.unsupported",
};

/** How Remove from library is going. */
type Removal = "idle" | "removing" | "removed";

/**
 * DesktopStateError for a Book: what went wrong, the way back to the library,
 * Reload Margin when that may help, and, when the Book is known, its cover and
 * Remove from library.
 */
export function BookError({ problem }: { problem: BookProblem }) {
  if (!useDesktopLayout()) return <PhoneBookError problem={problem} />;
  return (
    <div className="flex min-h-dvh flex-col bg-paper-2 text-ink">
      <header className="flex min-h-16 shrink-0 items-center border-b border-line bg-paper px-4 py-2.5">
        <LibraryLink />
      </header>
      <main className="flex flex-1 justify-center px-[clamp(16px,4vw,56px)] py-16">
        <ProblemDetails problem={problem} />
      </main>
    </div>
  );
}

function ProblemDetails({ problem }: { problem: BookProblem }) {
  switch (problem.reason) {
    case "missing-file":
    case "damaged":
    case "unsupported":
      return <KnownBookError book={problem.book} reason={REASON[problem.reason]} />;
    case "not-found":
    case "unreadable":
    case "engine-not-loaded":
      return (
        <div className="flex w-[min(100%,640px)] flex-col gap-3.5 self-center">
          <ErrorAlert heading={t("bookError.title")} reason={t(REASON[problem.reason])} />
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <BackToLibrary />
            {problem.reason === "engine-not-loaded" ? <ReloadMargin /> : null}
          </div>
        </div>
      );
    default: {
      const _exhaustive: never = problem;
      return _exhaustive;
    }
  }
}

function KnownBookError({ book, reason }: { book: Book; reason: MessageKey }) {
  const { removal, removed, remove, backLink } = useRemoval(book);
  return (
    <div className="flex w-[min(100%,1040px)] flex-wrap items-center gap-x-[72px] gap-y-12">
      {/* The Book's cover beside the dashed slot of the page Margin couldn't lay out. */}
      <div aria-hidden="true" className="relative aspect-[380/400] w-full max-w-[380px]">
        <div className="absolute top-[5%] left-[39.5%] h-[82.5%] w-[57.9%] rounded border-2 border-dashed border-line-drop bg-paper" />
        <div
          className={cn(
            "absolute top-[10%] left-[5.3%] w-[52.6%] -rotate-4 transition-opacity duration-(--motion-press) motion-reduce:transition-none",
            removed ? "opacity-35" : "opacity-70",
          )}
        >
          <Cover book={book} />
        </div>
      </div>
      <div className="flex min-w-0 flex-[1_1_400px] flex-col gap-3.5">
        <ErrorAlert heading={t("bookError.namedTitle", { title: book.title })} reason={t(reason)} />
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <BackToLibrary ref={backLink} />
          {removed ? null : (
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
          {removed ? (
            <>
              <span>{t("book.removed", { title: book.title })}</span>
              <ToastDetail>{t("book.removedDetail")}</ToastDetail>
            </>
          ) : null}
        </Toast>
      </div>
    </div>
  );
}

function PhoneBookError({ problem }: { problem: BookProblem }) {
  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <div className="flex shrink-0 px-5 pt-[max(52px,env(safe-area-inset-top))]">
        <BandBackLink icon="back" className="text-ink hover:bg-hover" />
      </div>
      <main className="flex flex-1 flex-col px-6 pt-3 pb-[max(40px,env(safe-area-inset-bottom))]">
        <PhoneProblemDetails problem={problem} />
      </main>
    </div>
  );
}

function PhoneProblemDetails({ problem }: { problem: BookProblem }) {
  switch (problem.reason) {
    case "missing-file":
    case "damaged":
    case "unsupported":
      return <PhoneKnownBookError book={problem.book} reason={REASON[problem.reason]} />;
    case "not-found":
    case "unreadable":
    case "engine-not-loaded":
      return (
        <>
          <PhoneAlert heading={t("bookError.title")} reason={t(REASON[problem.reason])} />
          <div className={PHONE_ACTIONS}>
            <BackToLibrary className="w-full" />
            {problem.reason === "engine-not-loaded" ? <ReloadMargin className="w-full" /> : null}
          </div>
        </>
      );
    default: {
      const _exhaustive: never = problem;
      return _exhaustive;
    }
  }
}

function PhoneKnownBookError({ book, reason }: { book: Book; reason: MessageKey }) {
  const { removal, removed, remove, backLink } = useRemoval(book);
  return (
    <>
      <div aria-hidden="true" className="relative mt-4 w-[140px] self-center">
        <div className="absolute inset-0 translate-x-3.5 translate-y-2.5 rotate-4 rounded-[4px_8px_8px_4px] border-2 border-dashed border-line-drop" />
        <div
          className={cn(
            "relative transition-opacity duration-(--motion-press) motion-reduce:transition-none",
            removed && "opacity-35",
          )}
        >
          <Cover book={book} />
        </div>
      </div>
      <PhoneAlert heading={t("bookError.namedTitle", { title: book.title })} reason={t(reason)} />
      <div className={PHONE_ACTIONS}>
        <Toast>
          {removed ? (
            <>
              <span>{t("book.removed", { title: book.title })}</span>
              <ToastDetail>{t("book.removedDetail")}</ToastDetail>
            </>
          ) : null}
        </Toast>
        <BackToLibrary ref={backLink} className="w-full" />
        {removed ? null : (
          <Button
            variant="danger-text"
            className="h-12"
            disabled={removal === "removing"}
            onClick={remove}
          >
            {t("bookError.remove")}
          </Button>
        )}
      </div>
    </>
  );
}

const PHONE_ACTIONS = "mt-auto flex flex-col gap-2 pt-8";

function PhoneAlert({ heading, reason }: { heading: string; reason: string }) {
  return (
    <div role="alert" className="mt-9 flex flex-col gap-2.5">
      <h1 className="m-0 font-display text-[32px] leading-[1.08] font-extrabold tracking-[-0.02em] [overflow-wrap:break-word]">
        {heading}
      </h1>
      <p className="m-0 text-base leading-normal text-ink-2">{reason}</p>
    </div>
  );
}

function useRemoval(book: Book) {
  const { library } = useLibrary();
  const [removal, setRemoval] = useState<Removal>("idle");
  const removed = removal === "removed";
  const backLink = useRef<HTMLAnchorElement>(null);

  // Remove leaves with the Book; focus moves to the way out instead of the page's start.
  useEffect(() => {
    if (removed) backLink.current?.focus();
  }, [removed]);

  function remove() {
    setRemoval("removing");
    library
      .remove(book.id)
      .then(() => setRemoval("removed"))
      .catch((error: unknown) => {
        // Nothing was removed: Remove stays, to try again.
        reportError(new Error(`Removing Book ${book.id} failed`, { cause: error }));
        setRemoval("idle");
      });
  }

  return { removal, removed, remove, backLink };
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

function BackToLibrary({ ref, className }: { ref?: Ref<HTMLAnchorElement>; className?: string }) {
  return (
    <Link
      ref={ref}
      to="/library"
      className={buttonVariants({ size: "hand", className: cn("no-underline", className) })}
    >
      {t("reader.back")}
    </Link>
  );
}
