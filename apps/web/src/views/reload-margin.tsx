import { Button } from "@margin/ui";
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n/t";

const INSTALL_WITHIN = 20_000;

/** Reloads Margin, for when this version's files are gone; an app installed on a phone may have no reload of its own. */
export function ReloadMargin({ className }: { className?: string }) {
  const [reloading, setReloading] = useState(false);
  const offered = useRef(false);

  useEffect(() => {
    offered.current = true;
    return () => {
      offered.current = false;
    };
  }, []);

  function reload() {
    setReloading(true);
    const tooLong = new Promise<void>((resolve) => setTimeout(resolve, INSTALL_WITHIN));
    // Offline, there is no new version to fetch: the one kept is all there is.
    void Promise.race([installNewVersion().catch(() => {}), tooLong]).then(() => {
      // Gone once the reader leaves or adds files, which a reload would cut off.
      if (offered.current) location.reload();
    });
  }

  return (
    <Button
      variant="outline"
      size="hand"
      className={className}
      disabled={reloading}
      onClick={reload}
    >
      {t(reloading ? "reload.reloading" : "reload.action")}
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
