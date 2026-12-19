"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";

import { cn } from "@vippin/ui/lib/utils";

interface MemberAreaTab {
  label: string;
  href: string;
  active: boolean;
}

/**
 * Tabs of the member area with a pill that glides to the active tab.
 * Pure CSS: a copy of the labels in the "active" colors sits on top and is
 * clipped (`clip-path`) to the active tab, so only `clip-path` animates.
 */
export function MemberAreaTabs({
  tabs,
  onNavigate,
  className,
  shallow,
}: {
  tabs: MemberAreaTab[];
  onNavigate?: () => void;
  className?: string;
  /** Tabs that only change the query of the current page: switch without a server round trip. */
  shallow?: (href: string) => boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [clip, setClip] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  // The pill moves on click, before the next page arrives (instant feedback).
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const routeActiveHref = tabs.find((tab) => tab.active)?.href ?? null;
  useEffect(() => setPendingHref(null), [routeActiveHref]);
  const pendingIndex = pendingHref ? tabs.findIndex((tab) => tab.href === pendingHref) : -1;
  const activeIndex = pendingIndex >= 0 ? pendingIndex : tabs.findIndex((tab) => tab.active);

  function handleClick(event: MouseEvent<HTMLAnchorElement>, href: string) {
    onNavigate?.();
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    if (href !== routeActiveHref) setPendingHref(href);
    if (shallow?.(href)) {
      event.preventDefault();
      window.history.pushState(null, "", href);
    }
  }

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const link = list.querySelectorAll<HTMLElement>("[data-tab]")[activeIndex];
      if (!link) {
        setClip(null);
        return;
      }
      const left = link.offsetLeft;
      const right = list.offsetWidth - left - link.offsetWidth;
      const top = link.offsetTop;
      const bottom = list.offsetHeight - top - link.offsetHeight;
      setClip(`inset(${top}px ${right}px ${bottom}px ${left}px round 9999px)`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [activeIndex]);

  // The first position appears in place; only later changes glide.
  useLayoutEffect(() => {
    if (clip && !ready) requestAnimationFrame(() => setReady(true));
  }, [clip, ready]);

  return (
    <div ref={listRef} className={cn(// Owner's call (19/12): soft top-to-bottom gradient, no blur; the bar floats over the Início banner.
    "from-card to-card/75 relative mx-auto flex w-max gap-2 rounded-full bg-gradient-to-b p-2", className)}>
      {tabs.map(({ label, href, active }) => (
        <Link
          key={href}
          href={href}
          data-tab
          onClick={(event) => handleClick(event, href)}
          aria-current={active ? "page" : undefined}
          className={cn(
            "text-muted-foreground flex min-h-10 items-center rounded-full px-5 text-sm font-medium underline-offset-4 outline-none transition-colors duration-300 focus-visible:text-foreground focus-visible:underline",
            !active && "mouse:hover:text-foreground",
          )}
        >
          {label}
        </Link>
      ))}
      {clip && (
        <div
          aria-hidden
          className={cn(
            // Keyboard focus without a grey ring: underline, also on the active tab drawn by this layer.
            "bg-secondary text-secondary-foreground pointer-events-none absolute inset-0 flex gap-2 rounded-full p-2 underline-offset-4 [a[aria-current=page]:focus-visible~&]:underline",
            ready && "ease-spring-soft transition-[clip-path] duration-500",
          )}
          style={{ clipPath: clip }}
        >
          {tabs.map(({ label, href }) => (
            <span key={href} className="flex min-h-10 items-center rounded-full px-5 text-sm font-medium">
              {label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
