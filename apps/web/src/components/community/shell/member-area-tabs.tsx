"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";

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
}: {
  tabs: MemberAreaTab[];
  onNavigate?: () => void;
  className?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [clip, setClip] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const activeIndex = tabs.findIndex((tab) => tab.active);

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
    <div ref={listRef} className={cn("bg-card relative mx-auto flex w-max gap-1 rounded-full p-1", className)}>
      {tabs.map(({ label, href, active }) => (
        <Link
          key={href}
          href={href}
          data-tab
          onClick={onNavigate}
          aria-current={active ? "page" : undefined}
          className={cn(
            "text-muted-foreground flex min-h-10 items-center rounded-full px-4 text-sm font-medium outline-none transition-colors duration-300 focus-visible:ring-4 focus-visible:ring-ring/30",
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
            "bg-secondary text-secondary-foreground pointer-events-none absolute inset-0 flex gap-1 rounded-full p-1",
            ready && "ease-spring-soft transition-[clip-path] duration-500",
          )}
          style={{ clipPath: clip }}
        >
          {tabs.map(({ label, href }) => (
            <span key={href} className="flex min-h-10 items-center rounded-full px-4 text-sm font-medium">
              {label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
