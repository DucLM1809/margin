import { Button } from "@margin/ui";
import { useState } from "react";
import { t } from "../i18n/t";

/** How long a new version may take to install before Margin reloads without it. */
const INSTALL_WITHIN = 20_000;

/** Reloads Margin, for when this version's files are gone; an installed app has no reload of its own. */
export function ReloadMargin({ className }: { className?: string }) {
  const [reloading, setReloading] = useState(false);

  function reload() {
    setReloading(true);
    const tooLong = new Promise<void>((resolve) => setTimeout(resolve, INSTALL_WITHIN));
    // Offline, there is no new version to fetch: the one kept is all there is.
    void Promise.race([installNewVersion().catch(() => {}), tooLong]).then(() => location.reload());
  }

  return (
    <Button
      variant="outline"
      size="hand"
      className={className}
      disabled={reloading}
      onClick={reload}
    >
      {t("reload.action")}
    </Button>
  );
}

/** The service worker serves the version it kept, so a reload alone would bring the old one back. */
async function installNewVersion(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  await registration?.update();
  const next = registration?.installing ?? registration?.waiting;
  if (!next) return;
  await new Promise<void>((resolve) => {
    const settle = () => {
      if (next.state === "activated" || next.state === "redundant") resolve();
    };
    next.addEventListener("statechange", settle);
    settle();
  });
}
