import { cn } from "@margin/ui";
import { Link } from "react-router";
import { t } from "../i18n/t";

/** The top bar's way back: a chevron and "Library". */
export function LibraryLink({ iconOnlyOnPhone = false }: { iconOnlyOnPhone?: boolean }) {
  return (
    <Link
      to="/library"
      className={cn(
        "flex h-11 shrink-0 items-center gap-1.5 rounded-full pr-3.5 pl-2 text-[15px] font-semibold text-ink no-underline hover:bg-hover",
        iconOnlyOnPhone && "max-[479px]:pr-2",
      )}
    >
      <svg
        aria-hidden="true"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M15 5l-7 7 7 7" />
      </svg>
      {/* Still named Library when only the icon shows. */}
      <span className={cn(iconOnlyOnPhone && "max-[479px]:sr-only")}>{t("reader.library")}</span>
    </Link>
  );
}
