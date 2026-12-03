import { buttonVariants } from "@margin/ui";
import { useEffect } from "react";
import { Link } from "react-router";
import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import { Underline } from "./underline";

/**
 * DesktopWelcome: shown once, on the first launch on this Device. The forest
 * panel with the illustration sits beside the text on wide windows and above it
 * on narrow ones; the two flex bases (520 + 480 px) set where they wrap, and the
 * welcome spec relies on that. "I already have a library" stays hidden until Sync exists, and
 * the body copy promises no Sync (ADR-0001).
 */
export function WelcomeView() {
  const { markWelcomed } = useLibrary();

  // Seen once is enough: later launches go straight to the library.
  useEffect(() => markWelcomed(), [markWelcomed]);

  return (
    <div className="flex min-h-dvh flex-wrap bg-paper text-ink">
      <div className="flex flex-[1_1_520px] items-center justify-center bg-forest px-[clamp(24px,4vw,64px)] py-14">
        <div className="flex aspect-[54/62] w-[min(100%,540px)] items-center justify-center rounded-sheet bg-paper p-7">
          <img
            src="/art/welcome-reader.svg"
            alt=""
            width={700}
            height={850}
            className="block size-full object-contain"
          />
        </div>
      </div>
      <main className="flex min-w-0 flex-[1_1_480px] flex-col justify-center px-[clamp(16px,6vw,96px)] py-[clamp(40px,8vw,120px)]">
        <div className="flex max-w-[520px] flex-col items-start">
          <span className="font-display text-[26px] leading-none font-extrabold tracking-[-0.02em]">
            {t("app.name")}
          </span>
          <h1 className="m-0 mt-10 font-display text-[clamp(48px,5vw,72px)] leading-[0.98] font-extrabold tracking-[-0.035em] break-words">
            {t("welcome.title")}
          </h1>
          <p className="m-0 mt-3.5 font-hand text-[clamp(25px,6.5vw,32px)] leading-[1.1] text-orange-ink">
            {t("app.tagline")}
          </p>
          <Underline width={300} />
          <p className="m-0 mt-[18px] text-[19px] leading-normal text-ink-2">{t("welcome.body")}</p>
          <Link
            to="/library"
            className={buttonVariants({ size: "hand", className: "mt-9 no-underline" })}
          >
            {t("welcome.addFirstBook")}
          </Link>
        </div>
      </main>
    </div>
  );
}
