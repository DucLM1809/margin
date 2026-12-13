import type { AccountDevice, AccountState, DeviceId, Library, SyncStatus } from "@margin/core";
import { Button, buttonVariants, Switch, Toast } from "@margin/ui";
import { useState } from "react";
import { Link } from "react-router";
import { t } from "../i18n/t";
import {
  STAYS_ON,
  syncedText,
  syncStatusText,
  THIS_DEVICE_KIND,
  useDevices,
  useNow,
  type DevicesLoad,
} from "../sync-display";
import { FLOATING_TOAST, useToast } from "../use-toast";
import { DeviceIcon } from "./device-icon";
import { useNeedsNetwork } from "./offline-banner";

/**
 * Settings' Sync section. Signed out, a way to sign in. Signed in, the
 * "Keep devices in step" switch: on, the Sync status (announced politely as
 * it changes), Sync now and the Account's Devices, each other one with Sign
 * out; off, that books and notes stay on this Device.
 */
export function SyncSection({
  library,
  account,
  status,
  headingClassName,
}: {
  library: Library;
  account: AccountState;
  status: SyncStatus;
  headingClassName: string;
}) {
  // Outside the section, so its only status region is the Sync status.
  const [toast, setToast] = useToast();
  const needsNetwork = useNeedsNetwork();
  return (
    <>
      <section aria-labelledby="sync" className="flex max-w-[460px] flex-col gap-4">
        <h2 id="sync" className={headingClassName}>
          {t("sync.title")}
        </h2>
        {account.status === "signed-in" ? (
          <SyncControls library={library} status={status} setToast={setToast} />
        ) : (
          <>
            <p className="m-0 text-[15px] text-ink-2">{t("sync.signedOut")}</p>
            <Link
              to="/sign-in"
              onClick={(event) => {
                if (!needsNetwork()) event.preventDefault();
              }}
              className={buttonVariants({ className: "self-start no-underline" })}
            >
              {t("sync.signIn")}
            </Link>
          </>
        )}
      </section>
      <Toast className={FLOATING_TOAST}>{toast}</Toast>
    </>
  );
}

/** Shows a Toast's message. */
type SetToast = ReturnType<typeof useToast>[1];

function SyncControls({
  library,
  status,
  setToast,
}: {
  library: Library;
  status: SyncStatus;
  setToast: SetToast;
}) {
  const on = status.kind !== "off";
  const now = useNow();
  const [syncing, setSyncing] = useState(false);
  const text = syncStatusText({ status, now });
  const needsNetwork = useNeedsNetwork();

  const syncNow = () => {
    if (!needsNetwork()) return;
    setSyncing(true);
    // How it went shows in the status.
    void library
      .syncNow()
      .catch((error: unknown) => reportError(error))
      .finally(() => setSyncing(false));
  };

  return (
    <>
      <Switch
        label={t("sync.switch")}
        description={t("sync.switch.body")}
        checked={on}
        onChange={(checked) => {
          void library.setSyncSwitch(checked).catch((error: unknown) => reportError(error));
        }}
      />
      {/* Stays in the page, so a change of status is announced. */}
      <div role="status" className="flex flex-col gap-1">
        {on && text ? (
          <>
            <p className="m-0 font-hand text-2xl leading-[1.1] text-orange-ink">{text.line}</p>
            {text.detail ? <p className="m-0 text-[15px] text-ink-2">{text.detail}</p> : null}
          </>
        ) : null}
        {on ? null : <p className="m-0 text-[15px] text-ink-2">{t(STAYS_ON[THIS_DEVICE_KIND])}</p>}
      </div>
      {on ? (
        <>
          <Button variant="outline" className="self-start" disabled={syncing} onClick={syncNow}>
            {syncing ? t("sync.syncing") : t("sync.syncNow")}
          </Button>
          <DevicesList
            library={library}
            now={now}
            lastSyncedHere={status.kind === "signed-out" ? null : status.lastSyncedAt}
            setToast={setToast}
          />
        </>
      ) : null}
    </>
  );
}

/** The Account's Devices, this one marked, each other one with Sign out. */
function DevicesList({
  library,
  now,
  lastSyncedHere,
  setToast,
}: {
  library: Library;
  now: number;
  /** When this Device last synced, as it knows itself. */
  lastSyncedHere: number | null;
  setToast: SetToast;
}) {
  const { load, reload, signOut } = useDevices(library);
  const [signingOut, setSigningOut] = useState<DeviceId | null>(null);

  const needsNetwork = useNeedsNetwork();

  const signOutDevice = (device: AccountDevice) => {
    if (!needsNetwork()) return;
    setSigningOut(device.id);
    void signOut(device)
      .then((outcome) =>
        setToast(
          outcome.status === "device-signed-out" || outcome.status === "not-found"
            ? t("sync.device.signedOut", { name: device.name })
            : t("sync.device.signOutFailed", { name: device.name }),
        ),
      )
      .catch((error: unknown) => reportError(error))
      .finally(() => setSigningOut(null));
  };

  return (
    <div className="flex flex-col gap-2">
      <h3 id="your-devices" className="m-0 text-sm font-bold text-ink-2">
        {t("sync.devices")}
      </h3>
      <DevicesBody
        load={load}
        reload={reload}
        now={now}
        lastSyncedHere={lastSyncedHere}
        signingOut={signingOut}
        onSignOut={signOutDevice}
      />
    </div>
  );
}

function DevicesBody({
  load,
  reload,
  now,
  lastSyncedHere,
  signingOut,
  onSignOut,
}: {
  load: DevicesLoad;
  reload: () => void;
  now: number;
  lastSyncedHere: number | null;
  signingOut: DeviceId | null;
  onSignOut: (device: AccountDevice) => void;
}) {
  switch (load.status) {
    case "loading":
      return <p className="m-0 text-[15px] text-ink-2">{t("sync.devices.loading")}</p>;
    case "signed-out":
      return null;
    case "offline":
      return <p className="m-0 text-[15px] text-ink-2">{t("sync.devices.offline")}</p>;
    case "failed":
      return (
        <div className="flex flex-wrap items-center gap-x-2">
          <p className="m-0 text-[15px] text-ink-2">{t("sync.devices.failed")}</p>
          <Button variant="text" className="h-9" onClick={reload}>
            {t("sync.devices.tryAgain")}
          </Button>
        </div>
      );
    case "listed":
      return (
        <ul
          aria-labelledby="your-devices"
          className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-xl border border-line p-0"
        >
          {load.devices.map((device) => (
            <li key={device.id} className="flex min-h-16 items-center gap-3 px-4 py-2.5">
              <DeviceIcon kind={device.kind} size={22} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-[15px] font-bold break-words text-ink">{device.name}</span>
                <span className="text-sm text-ink-2">
                  {device.thisDevice ? `${t("sync.device.this")} · ` : ""}
                  {syncedText({
                    // The list may have been read before this Device's latest
                    // run reached the API: its own time is never older.
                    at: device.thisDevice
                      ? latestTime(device.lastSyncedAt, lastSyncedHere)
                      : device.lastSyncedAt,
                    now,
                  })}
                </span>
              </div>
              {device.thisDevice ? null : (
                <Button
                  variant="text"
                  className="h-11 shrink-0"
                  aria-label={t("sync.device.signOutLabel", { name: device.name })}
                  disabled={signingOut === device.id}
                  onClick={() => onSignOut(device)}
                >
                  {t("sync.device.signOut")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      );
    default: {
      const _exhaustive: never = load;
      return _exhaustive;
    }
  }
}

/** The later of two times, either of which may be unknown (null). */
function latestTime(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.max(a, b);
}
