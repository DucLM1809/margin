import { t } from "../i18n/t";
import { Underline } from "./underline";

/** Launch screen (Splash artboard): wordmark on forest while the library opens. */
export function Splash() {
  return (
    <div className="on-forest flex min-h-dvh flex-col items-center justify-center bg-forest px-6 text-on-forest">
      <div className="flex flex-col items-center">
        <span className="font-display text-[64px] leading-none font-extrabold tracking-[-0.035em]">
          {t("app.name")}
        </span>
        <span className="mt-2.5 font-hand text-[26px] leading-[1.1] text-on-ink-2">
          {t("splash.tagline")}
        </span>
        <Underline width={230} />
      </div>
      <p role="status" className="absolute bottom-12 text-sm text-on-forest-2">
        {t("splash.status")}
      </p>
    </div>
  );
}
