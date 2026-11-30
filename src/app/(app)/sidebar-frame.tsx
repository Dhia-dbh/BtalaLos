"use client";

import { Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { createContext, use, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { rememberPreference, SIDEBAR_COOKIE } from "@/lib/ui-preferences";

const CollapsedContext = createContext<{ collapsed: boolean; expand: () => void }>({ collapsed: false, expand: () => {} });

/** Whether the sidebar is collapsed to its icons, for the parts that need more than CSS. */
export function useSidebarCollapsed(): boolean {
  return use(CollapsedContext).collapsed;
}

/** Opens a collapsed sidebar, for a part that needs its full width (the update notice). */
export function useExpandSidebar(): () => void {
  return use(CollapsedContext).expand;
}

/**
 * The sidebar's frame, collapsible to a strip of icons.
 * The choice is kept in a cookie, so the server renders the next page the
 * same way. Inside, `group-data-collapsed/sidebar:` variants hide what
 * doesn't fit, so the server-rendered parts need no state of their own.
 * Under md (768px) there's no room beside the screen: a top bar with the
 * brand and a menu button takes its place, and the sidebar opens over the
 * screen as a sheet, always expanded.
 */
export function SidebarFrame({
  initialCollapsed,
  brand,
  children,
}: {
  initialCollapsed: boolean;
  /** The logo, which the expand button replaces on hover while collapsed. */
  brand: ReactNode;
  children: ReactNode;
}) {
  const [stored, setStored] = useState(initialCollapsed);
  const [menuOpen, setMenuOpen] = useState(false);
  const sheetId = useId();
  const closeButton = useRef<HTMLButtonElement>(null);
  // Following a link closes the sheet.
  const pathname = usePathname();
  const [shownPath, setShownPath] = useState(pathname);
  if (pathname !== shownPath) {
    setShownPath(pathname);
    setMenuOpen(false);
  }
  useEffect(() => {
    if (menuOpen) closeButton.current?.focus();
  }, [menuOpen]);
  // The sheet only opens on narrow screens, where it's always expanded.
  const collapsed = stored && !menuOpen;
  const change = (next: boolean) => {
    setStored(next);
    rememberPreference(SIDEBAR_COOKIE, next ? "collapsed" : "expanded");
  };
  const toggle = () => change(!collapsed);
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;

  return (
    <CollapsedContext value={{ collapsed, expand: () => change(false) }}>
      <div className="rail flex items-center justify-between gap-3 border-b border-line py-2 pr-2 pl-4 md:hidden">
        <div className="flex min-w-0 items-center gap-2">{brand}</div>
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          aria-expanded={menuOpen}
          aria-controls={sheetId}
          className="grid size-10 shrink-0 place-items-center rounded-control text-ink hover:bg-hover"
        >
          <Menu size={20} aria-hidden="true" />
        </button>
      </div>
      {menuOpen && <div aria-hidden="true" onClick={() => setMenuOpen(false)} className="fixed inset-0 z-30 bg-black/40 motion-safe:animate-fade-in md:hidden" />}
      <aside
        id={sheetId}
        data-collapsed={collapsed || undefined}
        onKeyDown={(event) => {
          if (event.key === "Escape" && menuOpen) setMenuOpen(false);
        }}
        // Tabbing out of the open sheet closes it, so focus never sits behind it.
        onBlur={(event) => {
          if (menuOpen && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
        }}
        className={cn(
          "group/sidebar rail sticky top-0 flex h-screen shrink-0 flex-col self-start overflow-x-hidden overflow-y-auto motion-safe:transition-[width] motion-safe:duration-200",
          "max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-40 max-md:w-[min(300px,85vw)] max-md:overscroll-contain max-md:shadow-menu",
          !menuOpen && "max-md:hidden",
          collapsed ? "w-12" : "w-[260px]",
        )}
      >
        <div
          className={cn(
            "group/header relative flex items-center gap-2 border-b border-line",
            collapsed ? "justify-center px-1 py-3" : "pt-3 pr-3 pb-4 pl-4",
          )}
        >
          <div
            className={cn(
              "flex min-w-0 flex-1 items-center gap-2",
              // Collapsed, the logo and the expand button share one slot.
              collapsed &&
                "flex-none group-hover/header:opacity-0 group-has-[button:focus-visible]/header:opacity-0 motion-safe:transition-opacity",
            )}
          >
            {brand}
          </div>
          <button
            ref={closeButton}
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label="Close menu"
            className="grid size-10 shrink-0 place-items-center rounded-control text-muted hover:bg-hover hover:text-ink md:hidden"
          >
            <X size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={toggle}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(
              "grid size-7 shrink-0 place-items-center rounded-control text-muted hover:bg-hover hover:text-ink max-md:hidden",
              collapsed &&
                "absolute inset-0 m-auto size-8 bg-surface opacity-0 group-hover/header:opacity-100 focus-visible:opacity-100 motion-safe:transition-opacity",
            )}
          >
            <Icon size={16} aria-hidden="true" />
          </button>
        </div>
        {children}
      </aside>
    </CollapsedContext>
  );
}
