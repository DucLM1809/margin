import { buttonVariants, cn } from "@margin/ui";
import { useEffect } from "react";
import { Link } from "react-router";
import type { MessageKey } from "../i18n/en";
import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import { useDesktopLayout } from "./app-shell";
import { Underline } from "./underline";
import { WELCOME_HEADING, WelcomeLayout } from "./welcome-layout";

/**
 * DesktopWelcome, or Welcome below DESKTOP_MIN_WIDTH: shown once, on the first
 * launch on this Device. "I already have a library" leads to sign-in, so a new
 * Device can join its Account. The body copy promises no file upload (ADR-0001).
 */
export function WelcomeView() {
  const { markWelcomed } = useLibrary();
  const desktop = useDesktopLayout();

  // Seen once is enough: later launches go straight to the library.
  useEffect(() => markWelcomed(), [markWelcomed]);

  return desktop ? <DesktopWelcome /> : <PhoneWelcome />;
}

function DesktopWelcome() {
  return (
    <WelcomeLayout>
      <h1 className={WELCOME_HEADING}>{t("welcome.title")}</h1>
      <p className="m-0 mt-3.5 font-hand text-[clamp(25px,6.5vw,32px)] leading-[1.1] text-orange-ink">
        {t("app.tagline")}
      </p>
      <Underline width={300} />
      <p className="m-0 mt-[18px] text-[19px] leading-normal text-ink-2">{t("welcome.body")}</p>
      <div className="mt-9 flex flex-wrap items-center gap-x-4 gap-y-3">
        <Link to="/library" className={buttonVariants({ size: "hand", className: "no-underline" })}>
          {t("welcome.addFirstBook")}
        </Link>
        <Link
          to="/sign-in"
          className={buttonVariants({ variant: "text", className: "no-underline" })}
        >
          {t("welcome.haveLibrary")}
        </Link>
      </div>
    </WelcomeLayout>
  );
}

type FannedCover = {
  book: "mobyDick" | "frankenstein" | "littleWomen" | "odyssey" | "pride";
  /** Where it lies in the fan, its size and tilt, and its colours. */
  className: string;
};

/** The fan of hand-lettered covers, back to front, as the Welcome artboard lays it. */
const FAN: readonly FannedCover[] = [
  {
    book: "mobyDick",
    className:
      "left-[26px] top-[120px] w-[104px] h-[156px] -rotate-[11deg] bg-cv-ink text-on-ink-2",
  },
  {
    book: "frankenstein",
    className: "right-[30px] top-[78px] w-[104px] h-[156px] rotate-[9deg] bg-cv-sage text-ink",
  },
  {
    book: "littleWomen",
    className: "left-[50px] top-[262px] w-24 h-36 rotate-6 bg-cv-blush text-ink",
  },
  {
    book: "odyssey",
    className: "right-[44px] top-[250px] w-24 h-36 -rotate-[7deg] bg-cv-butter text-ink",
  },
  {
    book: "pride",
    className:
      "left-[calc(50%-74px)] top-[150px] w-[148px] h-[222px] -rotate-2 rounded-[4px_8px_8px_4px] bg-cv-orange text-ink px-3.5 pt-[18px] pb-3.5 pl-[19px] [--title:30px] [--author:11px]",
  },
];

function PhoneWelcome() {
  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <div aria-hidden="true" className="relative mx-auto h-[430px] w-full max-w-[390px] shrink-0">
        {FAN.map(({ book, className }) => (
          <div
            key={book}
            className={cn(
              "absolute box-border flex flex-col justify-between rounded-[3px_6px_6px_3px] px-2.5 pt-[13px] pb-2.5 pl-3.5 shadow-cover [--author:9px] [--title:20px]",
              className,
            )}
          >
            <div className="font-hand text-(length:--title) leading-none">
              {t(`welcome.cover.${book}.title` satisfies MessageKey)}
            </div>
            <div className="text-(length:--author) font-semibold">
              {t(`welcome.cover.${book}.author` satisfies MessageKey)}
            </div>
          </div>
        ))}
        <svg
          width="40"
          height="30"
          viewBox="0 0 40 30"
          className="absolute top-[104px] left-[calc(50%-45px)]"
        >
          <path
            d="M6 24 L10 6 M18 26 L24 4 M30 24 L36 10"
            fill="none"
            stroke="var(--orange)"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <main className="flex flex-1 flex-col px-7 pt-2 pb-[max(40px,calc(env(safe-area-inset-bottom)+16px))]">
        <h1 className="m-0 font-display text-[44px] leading-[1.02] font-extrabold tracking-[-0.03em] break-words">
          {t("welcome.title")}
        </h1>
        <p className="m-0 mt-2.5 font-hand text-[25px] leading-[1.1] text-orange-ink">
          {t("app.tagline")}
        </p>
        <Underline width={230} />
        <p className="m-0 mt-3.5 text-[17px] leading-[1.45] text-ink-2">{t("welcome.body")}</p>
        <Link
          to="/library"
          className={buttonVariants({ size: "hand", className: "mt-auto w-full no-underline" })}
        >
          {t("welcome.addFirstBook")}
        </Link>
        <Link
          to="/sign-in"
          className="mt-1.5 flex min-h-11 items-center self-center text-base font-semibold text-ink-2 no-underline hover:text-ink hover:underline"
        >
          {t("welcome.haveLibrary")}
        </Link>
      </main>
    </div>
  );
}
