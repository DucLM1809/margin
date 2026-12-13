import { API_BASE_PATH, HealthResponse } from "@margin/core/api";
import { Button } from "@margin/ui";
import { useState, useSyncExternalStore } from "react";
import { t } from "../i18n/t";
import { useDesktopLayout } from "./app-shell";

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
  const desktop = useDesktopLayout();
  const tried = useSyncExternalStore(subscribeTried, () => triedOffline);
  if (online) return null;
  if (!desktop) return tried ? <OfflinePopUp /> : null;
  return <Offline />;
}

/*
 * Whether something that needs the network was tried while offline: on a phone
 * that, not being offline alone, brings up the pop-up. Cleared once back online.
 */
let triedOffline = false;
const triedListeners = new Set<() => void>();

function setTriedOffline(tried: boolean) {
  triedOffline = tried;
  for (const listener of triedListeners) listener();
}

// For the app's lifetime, so coming back online clears it while no screen shows the pop-up.
window.addEventListener("online", () => setTriedOffline(false));

function subscribeTried(onChange: () => void) {
  triedListeners.add(onChange);
  return () => triedListeners.delete(onChange);
}

/**
 * For an action that needs the network: whether it can go ahead. Offline on a
 * phone it can't, and the offline pop-up says why. A desktop window keeps its
 * banner up while offline, so its actions go ahead and report how they went.
 */
export function useNeedsNetwork(): () => boolean {
  const desktop = useDesktopLayout();
  return () => {
    if (desktop || navigator.onLine) return true;
    setTriedOffline(true);
    return false;
  };
}

/** How long Retry waits for the API (ms). */
const RETRY_TIMEOUT = 5000;

/** Retry asks the API, as the browser can call itself online with no route to it. */
function OfflinePopUp() {
  const [checking, setChecking] = useState(false);
  const retry = () => {
    setChecking(true);
    fetch(`${API_BASE_PATH}/health`, { signal: AbortSignal.timeout(RETRY_TIMEOUT) })
      .then(async (response) => {
        // Only Margin's API answers in its shape; a captive portal's page doesn't.
        if (!HealthResponse.safeParse(await response.json()).success)
          throw new Error("Not the API");
        setTriedOffline(false);
      })
      .catch(() => setChecking(false));
  };
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-24 z-30 flex items-start gap-3 rounded-2xl bg-forest py-3.5 pr-2 pl-4 text-on-forest shadow-pop motion-safe:animate-rise-in"
    >
      <svg
        aria-hidden="true"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="mt-0.5 shrink-0"
      >
        <path d="M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0M12 19h.01M3 3l18 18" />
      </svg>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-bold">
          {checking ? t("offline.checking") : t("offline.popUpTitle")}
        </span>
        <span className="text-sm leading-[1.4] text-on-forest-2">{t("offline.popUpBody")}</span>
      </div>
      <Button
        variant="text"
        className="h-11 shrink-0 px-3 text-on-ink-2 hover:bg-hover-forest hover:text-on-ink-2 hover:no-underline"
        aria-disabled={checking}
        onClick={() => {
          if (!checking) retry();
        }}
      >
        {checking ? t("offline.checkingButton") : t("offline.retry")}
      </Button>
    </div>
  );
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
