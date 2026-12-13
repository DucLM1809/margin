import { cn } from "@margin/ui";
import { Link } from "react-router";
import { t } from "../i18n/t";

/** Paths of the band's way back: a chevron on Book detail, a cross on Finished. */
const ICON = { back: "M15 5l-7 7 7 7", close: "M6 6l12 12M18 6L6 18" } as const;

/** The way back to the library at the top of a forest band on a phone (BookDetail, BookFinished). */
export function BandBackLink({
  icon,
  className,
}: {
  icon: keyof typeof ICON;
  /** On paper rather than the band (StateBookError): ink colours. */
  className?: string;
}) {
  return (
    <Link
      to="/library"
      aria-label={t("book.back")}
      className={cn(
        "-mx-3 flex size-11 items-center justify-center self-start rounded-full text-on-forest hover:bg-hover-forest",
        className,
      )}
    >
      <svg
        aria-hidden="true"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={ICON[icon]} />
      </svg>
    </Link>
  );
}
