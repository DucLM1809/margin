import { buttonVariants } from "@margin/ui";
import { Link } from "react-router";
import { t } from "../i18n/t";
import { useLibraryLoad } from "../library-context";
import { useNeedsNetwork } from "./offline-banner";

/**
 * Says so when this Device learned it was signed out from another Device:
 * everything on it stays. The status region stays in the page, so the
 * message is announced when it appears; it goes once the Device signs in.
 */
export function SignedOutNotice() {
  const load = useLibraryLoad();
  const needsNetwork = useNeedsNetwork();
  const signedOutElsewhere =
    load.status === "open" && load.state.account.status === "signed-out-elsewhere";
  return (
    // Draws no box while empty, so it adds no gap to the page.
    <div role="status" className="contents">
      {signedOutElsewhere ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-line bg-paper-2 py-2.5 pr-2.5 pl-4 text-[15px] text-ink">
          <p className="m-0">{t("account.signedOutElsewhere")}</p>
          <Link
            to="/sign-in"
            onClick={(event) => {
              if (!needsNetwork()) event.preventDefault();
            }}
            className={buttonVariants({ variant: "text", className: "h-9 no-underline" })}
          >
            {t("account.signInAgain")}
          </Link>
        </div>
      ) : null}
    </div>
  );
}
