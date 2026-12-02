import { t } from "../i18n/t";
import { Wordmark } from "./wordmark";

/** Launch screen (Splash artboard): wordmark on forest while the library opens. */
export function Splash() {
  return (
    <div className="on-forest flex min-h-dvh flex-col items-center justify-center bg-forest px-6 text-on-forest">
      <Wordmark className="text-[64px]" />
      <p role="status" className="absolute bottom-12 text-sm text-on-forest-2">
        {t("splash.status")}
      </p>
    </div>
  );
}
