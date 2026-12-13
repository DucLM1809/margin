import { Button, buttonVariants, cn, IndeterminateBar } from "@margin/ui";
import { useId } from "react";
import { Link } from "react-router";
import { t } from "../i18n/t";
import type { LoadFailure } from "../library-context";
import { TITLE_HEADING } from "./app-shell";
import { Underline } from "./underline";

/**
 * DesktopStateError for the library: it didn't load. Try again shows its
 * progress while it runs; Open Settings is left out where Settings already is.
 */
export function LibraryLoadError({
  failure,
  level,
  openSettings = true,
}: {
  failure: LoadFailure;
  /** The heading's level: 1 on a screen of its own, 2 under the screen's title. */
  level: 1 | 2;
  openSettings?: boolean;
}) {
  const Heading = level === 1 ? "h1" : "h2";
  const id = useId();
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="flex flex-col items-center gap-4 py-[clamp(32px,8vh,96px)] text-center"
    >
      <div className="flex flex-col items-center">
        <Heading
          id={`${id}-heading`}
          className="m-0 font-display text-[clamp(30px,5vw,40px)] leading-[1.05] font-extrabold tracking-[-0.025em] text-balance"
        >
          {t("libraryError.title")}
        </Heading>
        <Underline width={160} />
      </div>
      <p className="m-0 max-w-[480px] text-base leading-normal text-ink-2">
        {t("libraryError.body")}
      </p>
      <div className="mt-3 flex flex-wrap justify-center gap-3">
        {/* aria-disabled, not disabled, so focus stays on the button while it runs. */}
        <Button
          aria-disabled={failure.retrying}
          onClick={() => {
            if (!failure.retrying) failure.retry();
          }}
          className="aria-disabled:cursor-progress aria-disabled:opacity-40"
        >
          {t("libraryError.tryAgain")}
        </Button>
        {openSettings ? (
          <Link
            to="/settings"
            className={buttonVariants({ variant: "outline", className: "no-underline" })}
          >
            {t("libraryError.openSettings")}
          </Link>
        ) : null}
      </div>
      {/* Always in the page, so screen readers hear the retry start. */}
      <div role="status" className="flex w-[min(100%,280px)] flex-col items-center gap-2">
        {failure.retrying ? (
          <>
            <span id={`${id}-progress`} className="text-sm text-ink-2">
              {t("libraryError.retrying")}
            </span>
            <IndeterminateBar labelledBy={`${id}-progress`} />
          </>
        ) : null}
      </div>
    </section>
  );
}

/**
 * StateLibraryError: the Library's title over an empty shelf with the problem
 * marked, what went wrong (or Trying again while it runs), and what to do at
 * the foot of the screen.
 */
export function PhoneLibraryError({ failure }: { failure: LoadFailure }) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-1 flex-col gap-6">
      <h1 id={`${id}-title`} className={cn(TITLE_HEADING, "text-[46px] leading-none")}>
        {t("library.title")}
      </h1>
      <EmptyShelf />
      {failure.retrying ? (
        <div role="status" className="flex flex-col gap-3">
          <h2 id={`${id}-progress`} className={PHONE_HEADING}>
            {t("libraryError.retrying")}
          </h2>
          <IndeterminateBar labelledBy={`${id}-progress`} />
        </div>
      ) : (
        <div role="alert" className="flex flex-col gap-2.5">
          <h2 className={PHONE_HEADING}>{t("libraryError.title")}</h2>
          <p className="m-0 text-base leading-normal text-ink-2">{t("libraryError.phoneBody")}</p>
        </div>
      )}
      <div className="mt-auto flex flex-col items-stretch gap-2">
        <Button
          size="hand"
          aria-disabled={failure.retrying}
          onClick={() => {
            if (!failure.retrying) failure.retry();
          }}
          className="aria-disabled:cursor-progress aria-disabled:opacity-40"
        >
          {t("libraryError.tryAgain")}
        </Button>
        <Link
          to="/settings"
          className="flex min-h-11 items-center self-center text-[15px] font-semibold text-ink-2 no-underline hover:text-ink hover:underline"
        >
          {t("libraryError.openSettings")}
        </Link>
      </div>
    </section>
  );
}

const PHONE_HEADING =
  "m-0 font-display text-[28px] leading-[1.1] font-extrabold tracking-[-0.02em]";

/** Three empty cover slots on the shelf's rule, the middle one marked with the problem. */
function EmptyShelf() {
  return (
    <div aria-hidden="true" className="grid grid-cols-3 gap-3.5 border-b-[3px] border-ink pb-3.5">
      <div className="aspect-[2/3] rounded-[4px] border-2 border-dashed border-line-drop" />
      <div className="flex aspect-[2/3] items-center justify-center rounded-[4px] border-2 border-dashed border-danger text-danger">
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        >
          <path d="M12 7v6M12 17h.01" />
        </svg>
      </div>
      <div className="aspect-[2/3] rounded-[4px] border-2 border-dashed border-line-drop" />
    </div>
  );
}
