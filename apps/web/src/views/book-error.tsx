import type { OpenFailure } from "@margin/core";
import { buttonVariants } from "@margin/ui";
import { Link } from "react-router";
import { t } from "../i18n/t";
import type { MessageKey } from "../i18n/en";
import { Underline } from "./underline";

/**
 * Why the reader couldn't show a Book: the Library's reasons, a file that won't
 * render, or storage that failed while opening it.
 */
export type BookErrorReason = OpenFailure | "damaged" | "unreadable";

const REASON: Record<BookErrorReason, MessageKey> = {
  "not-found": "bookError.notFound",
  "missing-file": "bookError.missingFile",
  damaged: "bookError.damaged",
  unreadable: "bookError.unreadable",
};

/** DesktopStateError for a Book: what went wrong, and the way back to the library. */
export function BookError({ reason }: { reason: BookErrorReason }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-paper px-4 py-12 text-center text-ink">
      <div className="flex max-w-[560px] flex-col items-center gap-4">
        <div className="flex flex-col items-center">
          <h1 className="m-0 font-display text-[clamp(30px,5vw,40px)] leading-[1.05] font-extrabold tracking-[-0.025em] text-balance">
            {t("bookError.title")}
          </h1>
          <Underline width={160} />
        </div>
        <p className="m-0 text-base leading-normal text-ink-2">{t(REASON[reason])}</p>
        <Link to="/library" className={buttonVariants({ className: "mt-3 no-underline" })}>
          {t("reader.back")}
        </Link>
      </div>
    </main>
  );
}
