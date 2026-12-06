import {
  describeDevice,
  type AccountDevice,
  type DeviceKind,
  type DeviceSignOutOutcome,
  type DevicesOutcome,
  type Library,
  type SyncStatus,
} from "@margin/core";
import { useCallback, useEffect, useState } from "react";
import type { MessageKey } from "./i18n/en";
import { formatTimeAgo, t } from "./i18n/t";

/** What kind of Device this one is, as it introduces itself when it signs in. */
export const THIS_DEVICE_KIND: DeviceKind = describeDevice(navigator).kind;

/** "Your books and notes stay on this … only", for each kind of Device. */
export const STAYS_ON: Record<DeviceKind, MessageKey> = {
  phone: "sync.off.phone",
  tablet: "sync.off.tablet",
  computer: "sync.off.computer",
};

/** How often relative times ("Synced 5 minutes ago") are worked out again (ms). */
const TICK = 30 * 1000;

/** The time now, renewed every half minute, for relative times to move on. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** "Synced just now", "Synced 5 minutes ago", or that it hasn't yet. */
export function syncedText({ at, now }: { at: number | null; now: number }): string {
  return at === null ? t("sync.notYet") : t("sync.syncedAt", { when: formatTimeAgo({ at, now }) });
}

/** What a Sync status tells the reader: a line, and what to do when there is something to do. */
export interface SyncStatusText {
  line: string;
  detail: string | null;
}

/**
 * The Sync status as the reader reads it while Sync is on; null signed out
 * or switched off. Syncing again after a sync keeps saying when it last
 * synced, so a look every few seconds doesn't flicker or chatter.
 */
export function syncStatusText({
  status,
  now,
}: {
  status: SyncStatus;
  now: number;
}): SyncStatusText | null {
  switch (status.kind) {
    case "signed-out":
    case "off":
      return null;
    case "syncing":
      return {
        line:
          status.lastSyncedAt === null
            ? t("sync.syncing")
            : syncedText({ at: status.lastSyncedAt, now }),
        detail: null,
      };
    case "idle":
      return { line: syncedText({ at: status.lastSyncedAt, now }), detail: null };
    case "waiting-for-network":
      return { line: t("sync.waiting"), detail: t("sync.waiting.body") };
    case "failed":
      return { line: t("sync.failed"), detail: t("sync.failed.body") };
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

/** The Account's Devices, as far as they have loaded. */
export type DevicesLoad = { status: "loading" } | DevicesOutcome;

/** How often a shown Devices list is read again, for when each last synced (ms). */
const DEVICES_REFRESH = 60 * 1000;

/**
 * The Account's Devices, read when shown, every minute, and after signing
 * one out; a list already shown stays while it is read again. For views
 * shown only while signed in.
 */
export function useDevices(library: Library): {
  load: DevicesLoad;
  reload: () => void;
  signOut: (device: AccountDevice) => Promise<DeviceSignOutOutcome>;
} {
  const [load, setLoad] = useState<DevicesLoad>({ status: "loading" });
  const [reads, setReads] = useState(0);
  const reload = useCallback(() => setReads((count) => count + 1), []);

  useEffect(() => {
    let cancelled = false;
    const read = () => {
      library
        .devices()
        .then((outcome) => {
          if (cancelled) return;
          // A list already shown stays when reading it again fails.
          setLoad((current) =>
            outcome.status !== "listed" && current.status === "listed" ? current : outcome,
          );
        })
        .catch((error: unknown) => {
          reportError(error);
          if (!cancelled) setLoad({ status: "failed" });
        });
    };
    read();
    const timer = window.setInterval(read, DEVICES_REFRESH);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [library, reads]);

  const signOut = useCallback(
    async (device: AccountDevice) => {
      const outcome = await library.signOutDevice(device.id);
      reload();
      return outcome;
    },
    [library, reload],
  );

  return { load, reload, signOut };
}
