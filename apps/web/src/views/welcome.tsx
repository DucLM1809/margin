import { buttonVariants, cn } from "@margin/ui";
import { useEffect } from "react";
import { Link } from "react-router";
import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import { Underline } from "./underline";

/**
 * DesktopWelcome: shown once, on an install's first launch. "I already have a
 * library" stays hidden until Sync exists.
 */
export function WelcomeView() {
  const { markWelcomed } = useLibrary();

  // Seen once is enough: later launches go straight to the library.
  useEffect(() => markWelcomed(), [markWelcomed]);

  return (
    <div className="flex min-h-dvh flex-wrap items-stretch bg-paper text-ink">
      <div className="on-forest flex flex-[1_1_520px] flex-col items-center justify-center bg-forest px-6 py-16 text-on-forest">
        <span className="font-display text-[clamp(52px,8vw,72px)] leading-none font-extrabold tracking-[-0.035em]">
          {t("app.name")}
        </span>
        <span className="mt-2.5 font-hand text-[26px] leading-[1.1] text-on-ink-2">
          {t("splash.tagline")}
        </span>
        <Underline width={230} />
      </div>
      <main className="flex flex-[1_1_520px] flex-col justify-center px-[clamp(16px,6vw,96px)] py-16">
        <div className="flex max-w-[520px] flex-col items-start gap-6">
          <div className="flex flex-col">
            <h1 className="m-0 font-display text-[clamp(36px,5vw,52px)] leading-[1.02] font-extrabold tracking-[-0.03em]">
              {t("welcome.title")}
            </h1>
            <Underline width={130} />
          </div>
          <p className="m-0 text-lg leading-normal text-ink-2">{t("welcome.body")}</p>
          <Link to="/library" className={cn(buttonVariants(), "no-underline")}>
            {t("welcome.addFirstBook")}
          </Link>
          <p className="m-0 font-hand text-[21px] leading-[1.3] text-orange-ink">
            {t("welcome.footnote")}
          </p>
        </div>
      </main>
    </div>
  );
}
