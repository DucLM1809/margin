import type { Library, SyncStatus } from "@margin/core";
import { t } from "../i18n/t";
import { useLibraryLoad } from "../library-context";
import { STAYS_ON, syncStatusText, THIS_DEVICE_KIND, useDevices, useNow } from "../sync-display";
import { DeviceIcon } from "./device-icon";

/**
 * The desktop sidebar's Sync block, as DesktopLibrary: the Sync status, the
 * Account's Devices by kind, and what stays in step. Hidden when signed out,
 * and at phone width. Settings announces status changes; this doesn't too.
 */
export function SidebarSync() {
  const load = useLibraryLoad();
  if (load.status !== "open" || load.state.account.status !== "signed-in") return null;
  return <SyncBlock library={load.state.library} status={load.state.syncStatus} />;
}

function SyncBlock({ library, status }: { library: Library; status: SyncStatus }) {
  const now = useNow();
  const { load } = useDevices(library);
  const text = syncStatusText({ status, now });
  return (
    <section
      aria-label={t("sync.sidebar.label")}
      className="flex flex-col gap-2.5 rounded-xl border border-line bg-paper px-3.5 py-3 max-md:hidden"
    >
      <p className="m-0 font-hand text-[22px] leading-[1.1] text-orange-ink">
        {text ? text.line : t(STAYS_ON[THIS_DEVICE_KIND])}
      </p>
      {load.status === "listed" ? (
        <ul aria-label={t("sync.devices")} className="m-0 flex list-none flex-col gap-1 p-0">
          {load.devices.map((device) => (
            <li key={device.id} className="flex items-center gap-2 text-sm text-ink">
              <DeviceIcon kind={device.kind} size={18} />
              <span className="min-w-0 truncate">{device.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="m-0 text-[13px] leading-snug text-ink-2">{t("sync.sidebar.body")}</p>
    </section>
  );
}
