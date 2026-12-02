import { Button } from "@margin/ui";
import { useState, useSyncExternalStore } from "react";
import { t } from "../i18n/t";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** Whether the browser has a network, kept up to date. */
function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

/**
 * Shown while the network is off: everything still works, since Books live on
 * this Device. "Check again" looks once more, and says so if still offline.
 */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return <Offline />;
}

function Offline() {
  // Whether "Check again" found the network still off; a new offline spell starts fresh.
  const [stillOffline, setStillOffline] = useState(false);
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-line bg-paper-2 py-2.5 pr-2.5 pl-4 text-[15px] text-ink"
    >
      <p className="m-0">
        <strong className="font-bold">
          {stillOffline ? t("offline.stillOffline") : t("offline.title")}
        </strong>{" "}
        {t("offline.body")}
      </p>
      <Button variant="text" className="h-9" onClick={() => setStillOffline(!navigator.onLine)}>
        {t("offline.checkAgain")}
      </Button>
    </div>
  );
}
