import { buttonVariants } from "@margin/ui";
import { useEffect } from "react";
import { Link } from "react-router";
import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import { Underline } from "./underline";
import { WELCOME_HEADING, WelcomeLayout } from "./welcome-layout";

/**
 * DesktopWelcome: shown once, on the first launch on this Device. "I already
 * have a library" leads to sign-in, so a new Device can join its Account. The
 * body copy promises no file upload (ADR-0001).
 */
export function WelcomeView() {
  const { markWelcomed } = useLibrary();

  // Seen once is enough: later launches go straight to the library.
  useEffect(() => markWelcomed(), [markWelcomed]);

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
