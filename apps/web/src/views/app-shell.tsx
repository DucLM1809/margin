import { DESKTOP_MIN_WIDTH } from "@margin/epub";
import { cn, TabBar, type TabBarLinkProps } from "@margin/ui";
import type { ReactNode } from "react";
import { Link, matchPath, NavLink, useLocation } from "react-router";
import { t } from "../i18n/t";
import { useMediaQuery } from "../use-media-query";
import { OfflineBanner } from "./offline-banner";
import { SidebarSync } from "./sidebar-sync";
import { SignedOutNotice } from "./signed-out-notice";
import { Underline } from "./underline";

const NAV_LINK =
  "flex h-11 items-center gap-3 rounded-lg px-3 text-[15px] font-medium text-ink no-underline hover:bg-hover aria-[current=page]:bg-ink aria-[current=page]:font-bold aria-[current=page]:text-on-ink";

/** The title each AppShell screen opens with, 60 px on a wide window, as the design's artboards. */
export const TITLE_HEADING =
  "m-0 font-display text-[clamp(44px,7vw,60px)] leading-[0.95] font-extrabold tracking-[-0.03em]";

type Tab = "library" | "notes" | "settings";

const TABS = ["library", "notes", "settings"] as const satisfies readonly Tab[];

const TAB_PATHS: Record<Tab, string> = {
  library: "/library",
  notes: "/notes",
  settings: "/settings",
};

/**
 * The tab a path sits under: each tab's own page, and in Library's section
 * Book detail and Finished. None elsewhere (the start, where a library that
 * failed to open says so; Adding books shows no tab bar).
 */
function tabOf(pathname: string): { tab: Tab; at: "page" | "section" } | null {
  const own = TABS.find((tab) => matchPath(TAB_PATHS[tab], pathname));
  if (own) return { tab: own, at: "page" };
  const inLibrary = matchPath("/book/:id/*", pathname) !== null;
  return inLibrary ? { tab: "library", at: "section" } : null;
}

/** Which artboards the window takes: desktop from DESKTOP_MIN_WIDTH, phone below. */
export type Layout = "desktop" | "phone";

/**
 * Whether the window takes the desktop artboards (from DESKTOP_MIN_WIDTH) or
 * the phone ones, kept up to date as it is resized.
 */
export function useDesktopLayout(): boolean {
  return useMediaQuery(`(min-width: ${DESKTOP_MIN_WIDTH}px)`);
}

/**
 * The app frame: from DESKTOP_MIN_WIDTH the desktop artboards' left sidebar
 * beside the current view (stacking above it on a narrow desktop window);
 * narrower, the phone artboards' tab bar under it, or the view's own
 * `phoneFooter` in its place. The view keeps its place in the tree either way
 * (each frame's own part leaves an empty slot when it isn't shown), so
 * crossing the threshold keeps what the view holds.
 */
export function AppShell({
  band,
  phoneFooter,
  children,
}: {
  /**
   * The view's forest band: first in the view on a desktop window; below
   * DESKTOP_MIN_WIDTH, edge to edge at the top of the window, above the notices.
   */
  band?: ReactNode;
  /** Kept at the bottom of the window below DESKTOP_MIN_WIDTH, instead of the tab bar. */
  phoneFooter?: ReactNode;
  children: ReactNode;
}) {
  const desktop = useDesktopLayout();
  return (
    <div
      className={cn(
        "flex min-h-dvh bg-paper text-ink",
        desktop ? "flex-wrap items-stretch" : "flex-col",
      )}
    >
      {desktop ? <Sidebar /> : null}
      <main
        className={cn(
          "min-w-0 pb-14",
          // The phone artboards' 20 px gutter.
          desktop
            ? "flex-[999_1_560px] px-[clamp(16px,3.5vw,56px)] pt-10"
            : "flex flex-1 flex-col px-5",
          !desktop && (band ? "pt-0" : "pt-10"),
        )}
      >
        {desktop || !band ? null : <div className="-mx-5 mb-6">{band}</div>}
        {/* Grows on a phone, so a screen can keep its main action at the foot. */}
        <div className="mx-auto flex w-full max-w-[1180px] flex-1 flex-col gap-8">
          <OfflineBanner />
          <SignedOutNotice />
          {desktop ? band : null}
          {children}
        </div>
      </main>
      {desktop ? null : (phoneFooter ?? <PhoneTabBar />)}
    </div>
  );
}

/** The desktop artboards' sidebar: the wordmark, the main navigation and the Sync block. */
function Sidebar() {
  return (
    <aside className="flex max-w-full flex-[1_1_248px] flex-col gap-7 border-r border-line bg-paper-2 px-4 pt-7 pb-6">
      <div className="flex flex-col px-2.5">
        <span className="font-display text-[30px] leading-none font-extrabold tracking-[-0.025em]">
          {t("app.name")}
        </span>
        <Underline width={92} />
      </div>
      <nav aria-label={t("nav.main")} className="flex flex-col gap-0.5">
        <NavLink to={TAB_PATHS.library} className={NAV_LINK}>
          <LibraryIcon size={20} />
          {t("nav.library")}
        </NavLink>
        <NavLink to={TAB_PATHS.notes} className={NAV_LINK}>
          <NotesIcon size={20} />
          {t("nav.notes")}
        </NavLink>
        <NavLink to={TAB_PATHS.settings} className={NAV_LINK}>
          <SettingsIcon size={20} />
          {t("nav.settings")}
        </NavLink>
      </nav>
      <SidebarSync />
    </aside>
  );
}

/** The phone artboards' tab bar, kept at the bottom of the window. */
function PhoneTabBar() {
  const current = tabOf(useLocation().pathname);
  const items = [
    { tab: "library", label: t("nav.library"), icon: <LibraryIcon size={22} /> },
    { tab: "notes", label: t("nav.tab.notes"), icon: <NotesIcon size={22} /> },
    { tab: "settings", label: t("nav.settings"), icon: <SettingsIcon size={22} /> },
  ] as const satisfies readonly { tab: Tab; label: string; icon: ReactNode }[];
  return (
    <TabBar
      label={t("nav.main")}
      link={RouterLink}
      className="sticky bottom-0 z-10"
      items={items.map(({ tab, label, icon }) => ({ href: TAB_PATHS[tab], label, icon }))}
      current={current ? { href: TAB_PATHS[current.tab], at: current.at } : null}
    />
  );
}

function RouterLink({ href, children, ...props }: TabBarLinkProps) {
  return (
    <Link to={href} {...props}>
      {children}
    </Link>
  );
}

function LibraryIcon({ size }: { size: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    >
      <path d="M4 4h4v16H4zM10 4h4v16h-4zM15.8 5.2l3.4-.9 3.3 14.6-3.4.9z" />
    </svg>
  );
}

function NotesIcon({ size }: { size: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d="M4 20h4L19 9l-4-4L4 16v4z" />
      <path d="M13.5 6.5l4 4" />
    </svg>
  );
}

function SettingsIcon({ size }: { size: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </svg>
  );
}
