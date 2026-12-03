import { t } from "../i18n/t";
import { Wordmark } from "./wordmark";

/**
 * Launch screen (Splash artboard): the still life of books, plant and mug over
 * the wordmark on forest while the library opens. The still life is drawn to run
 * off the right edge, so on narrow windows it does, as on the phone artboard; on
 * wider ones it sits centred. It rises in once; under reduced motion it is simply
 * there.
 */
export function Splash() {
  return (
    <div className="on-forest flex min-h-dvh flex-col items-center justify-center gap-7 bg-forest px-6 pt-12 pb-24 text-on-forest">
      <img
        src="/art/splash-still-life.svg"
        alt=""
        width={314}
        height={456}
        className="-mr-6 block h-[min(456px,50dvh)] w-auto self-end motion-safe:animate-rise-in sm:mr-0 sm:self-center"
      />
      <Wordmark className="text-[64px]" />
      <p role="status" className="absolute bottom-12 text-sm text-on-forest-2">
        {t("splash.status")}
      </p>
    </div>
  );
}
