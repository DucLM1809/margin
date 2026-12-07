import type { ComponentType, ReactNode } from "react";
import { cn } from "./cn";

/** What the tab bar hands the link it draws each tab with. */
export interface TabBarLinkProps {
  href: string;
  className: string;
  "aria-current": "page" | undefined;
  children: ReactNode;
}

export interface TabBarItem {
  href: string;
  label: string;
  /** Decorative: the label names the tab. */
  icon: ReactNode;
  current: boolean;
}

export interface TabBarProps {
  /** The navigation landmark's name. */
  label: string;
  items: readonly TabBarItem[];
  /** Draws each tab's link, such as a router's; a plain anchor by default. */
  link?: ComponentType<TabBarLinkProps>;
  className?: string;
}

function Anchor({ href, className, "aria-current": current, children }: TabBarLinkProps) {
  return (
    <a href={href} className={className} aria-current={current}>
      {children}
    </a>
  );
}

const TAB =
  "relative flex h-(--tab-bar-height) min-w-11 flex-1 flex-col items-center justify-center gap-1 font-ui text-[11px] leading-none font-semibold text-ink-2 no-underline aria-[current=page]:font-bold aria-[current=page]:text-ink";

/**
 * The phone app's bottom navigation (phone artboards): a labelled landmark of
 * tabs, each an icon over its label, the current one marked with the orange
 * rule along its top edge and announced as the current page. It pads itself
 * clear of the home indicator and the rounded corners (the safe areas).
 */
export function TabBar({ label, items, link: Link = Anchor, className }: TabBarProps) {
  return (
    <nav
      aria-label={label}
      className={cn("border-t border-line bg-card", className)}
      style={{
        paddingBottom: "env(safe-area-inset-bottom)",
        paddingLeft: "env(safe-area-inset-left)",
        paddingRight: "env(safe-area-inset-right)",
      }}
    >
      <ul className="m-0 flex list-none p-0">
        {items.map((item) => (
          <li key={item.href} className="flex flex-1">
            <Link href={item.href} className={TAB} aria-current={item.current ? "page" : undefined}>
              {item.current ? (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 h-[3px] w-8 -translate-x-1/2 rounded-b-full bg-orange"
                />
              ) : null}
              <span aria-hidden="true" className="flex size-6 items-center justify-center">
                {item.icon}
              </span>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
