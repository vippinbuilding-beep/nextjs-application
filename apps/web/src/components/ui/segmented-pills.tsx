"use client";

import { useLayoutEffect, useRef, useState } from "react";

import { cn } from "@vippin/ui/lib/utils";

export interface SegmentedPillOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedPillsProps<T extends string> {
  options: readonly SegmentedPillOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
  /** Allows pills to wrap into multiple rows on narrow screens. */
  wrap?: boolean;
  className?: string;
}

/**
 * Monochrome segmented control with a sliding active pill (pure CSS `clip-path`,
 * matching `MemberAreaTabs`). Only `clip-path` animates, using `ease-spring-soft`.
 */
export function SegmentedPills<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
  wrap = true,
  className,
}: SegmentedPillsProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [clip, setClip] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const activeIndex = value === null ? -1 : options.findIndex((option) => option.value === value);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const measure = () => {
      if (activeIndex < 0) {
        setClip(null);
        return;
      }
      const button = container.querySelectorAll<HTMLElement>("[data-pill]")[activeIndex];
      if (!button) {
        setClip(null);
        return;
      }
      const left = button.offsetLeft;
      const right = container.offsetWidth - left - button.offsetWidth;
      const top = button.offsetTop;
      const bottom = container.offsetHeight - top - button.offsetHeight;
      setClip(`inset(${top}px ${right}px ${bottom}px ${left}px round 9999px)`);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [activeIndex, options]);

  // First layout appears in place; only subsequent selections glide.
  useLayoutEffect(() => {
    if (clip && !ready) {
      const id = requestAnimationFrame(() => setReady(true));
      return () => cancelAnimationFrame(id);
    }
  }, [clip, ready]);

  const itemClass =
    "flex min-h-9 items-center justify-center rounded-full px-3.5 text-sm font-medium whitespace-nowrap select-none";

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "bg-muted relative inline-flex w-fit max-w-full gap-1 p-1",
        wrap ? "flex-wrap rounded-2xl" : "rounded-full",
        disabled && "opacity-60",
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            data-pill
            disabled={disabled}
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              itemClass,
              "interactive-press text-muted-foreground cursor-pointer outline-none transition-colors duration-200 focus-visible:ring-4 focus-visible:ring-ring/30 disabled:pointer-events-none",
              !active && "mouse:hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}

      {clip && (
        <div
          aria-hidden
          className={cn(
            "bg-secondary text-secondary-foreground pointer-events-none absolute inset-0 flex gap-1 p-1",
            wrap ? "flex-wrap rounded-2xl" : "rounded-full",
            ready && "ease-spring-soft transition-[clip-path] duration-300",
          )}
          style={{ clipPath: clip }}
        >
          {options.map((option) => (
            <span key={option.value} className={itemClass}>
              {option.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
