import { cn } from "@margin/ui";
import { t } from "../i18n/t";
import { Underline } from "./underline";

/** The Margin wordmark and tagline, as the splash and the welcome show it on forest. */
export function Wordmark({ className }: { className: string }) {
  return (
    <div className="flex flex-col items-center">
      <span
        className={cn("font-display leading-none font-extrabold tracking-[-0.035em]", className)}
      >
        {t("app.name")}
      </span>
      <span className="mt-2.5 font-hand text-[26px] leading-[1.1] text-on-ink-2">
        {t("splash.tagline")}
      </span>
      <Underline width={230} />
    </div>
  );
}
