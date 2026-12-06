import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { t } from "../i18n/t";
import { OfflineBanner } from "./offline-banner";
import { SidebarSync } from "./sidebar-sync";
import { SignedOutNotice } from "./signed-out-notice";
import { Underline } from "./underline";

const NAV_LINK =
  "flex h-11 items-center gap-3 rounded-lg px-3 text-[15px] font-medium text-ink no-underline hover:bg-hover aria-[current=page]:bg-ink aria-[current=page]:font-bold aria-[current=page]:text-on-ink";

/** The title each AppShell screen opens with, 60 px on a wide window, as the design's artboards. */
export const TITLE_HEADING =
  "m-0 font-display text-[clamp(44px,7vw,60px)] leading-[0.95] font-extrabold tracking-[-0.03em]";

/** Desktop layout: left sidebar navigation, then the current view. Stacks at phone width. */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-wrap items-stretch bg-paper text-ink">
      <aside className="flex max-w-full flex-[1_1_248px] flex-col gap-7 border-r border-line bg-paper-2 px-4 pt-7 pb-6">
        <div className="flex flex-col px-2.5">
          <span className="font-display text-[30px] leading-none font-extrabold tracking-[-0.025em]">
            {t("app.name")}
          </span>
          <Underline width={92} />
        </div>
        <nav aria-label={t("nav.main")} className="flex flex-col gap-0.5">
          <NavLink to="/library" className={NAV_LINK}>
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            >
              <path d="M4 4h4v16H4zM10 4h4v16h-4zM15.8 5.2l3.4-.9 3.3 14.6-3.4.9z" />
            </svg>
            {t("nav.library")}
          </NavLink>
          <NavLink to="/notes" className={NAV_LINK}>
            <svg
              aria-hidden="true"
              width="20"
              height="20"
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
            {t("nav.notes")}
          </NavLink>
          <NavLink to="/settings" className={NAV_LINK}>
            <svg
              aria-hidden="true"
              width="20"
              height="20"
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
            {t("nav.settings")}
          </NavLink>
        </nav>
        <SidebarSync />
      </aside>
      <main className="min-w-0 flex-[999_1_560px] px-[clamp(16px,3.5vw,56px)] pt-10 pb-14">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-8">
          <OfflineBanner />
          <SignedOutNotice />
          {children}
        </div>
      </main>
    </div>
  );
}
