import type { ReactNode } from "react";
import { t } from "../i18n/t";

/** The welcome's main heading; the sign-in screens use it too. */
export const WELCOME_HEADING =
  "m-0 mt-10 font-display text-[clamp(48px,5vw,72px)] leading-[0.98] font-extrabold tracking-[-0.035em] break-words";

/**
 * The DesktopWelcome layout: the forest panel with the illustration beside
 * the text on wide windows and above it on narrow ones; the two flex bases
 * (520 + 480 px) set where they wrap, and the welcome spec relies on that.
 * The sign-in screens, which have no artboard, are built on it.
 */
export function WelcomeLayout({ children }: { children: ReactNode }) {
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
          {children}
        </div>
      </main>
    </div>
  );
}
