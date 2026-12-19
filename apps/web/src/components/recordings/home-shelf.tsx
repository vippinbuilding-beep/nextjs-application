"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "@vippin/ui/lib/utils";

export interface HomeShelfRowProps {
  id: string;
  title: string;
  /** Optional link rendered on the right as "Ver tudo". */
  seeAllHref?: string;
  /** Optional click action rendered on the right as "Ver tudo". */
  onSeeAll?: () => void;
  children: React.ReactNode;
}

/**
 * Horizontal streaming shelf with CSS scroll-snap, touch drag on mobile,
 * and mouse-only previous/next arrows on desktop.
 */
export function HomeShelfRow({
  id,
  title,
  seeAllHref,
  onSeeAll,
  children,
}: HomeShelfRowProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    updateScrollState();

    const onScroll = () => updateScrollState();
    el.addEventListener("scroll", onScroll, { passive: true });

    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateScrollState) : null;
    observer?.observe(el);

    return () => {
      el.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, [updateScrollState, children]);

  function scrollByDirection(direction: -1 | 1) {
    const el = listRef.current;
    if (!el) return;
    const distance = Math.max(280, Math.round(el.clientWidth * 0.8));
    el.scrollBy({ left: direction * distance, behavior: "smooth" });
  }

  const headingId = `shelf-${id}`;

  return (
    <section className="flex flex-col gap-4" aria-labelledby={headingId}>
      <div className="flex items-baseline justify-between gap-4">
        <h2
          id={headingId}
          className="text-xl font-semibold tracking-[-0.02em] text-foreground sm:text-2xl"
        >
          {title}
        </h2>

        {seeAllHref ? (
          <Link
            href={seeAllHref}
            className="text-muted-foreground hover:text-foreground shrink-0 rounded-md text-sm font-medium outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30"
          >
            Ver tudo
          </Link>
        ) : onSeeAll ? (
          <button
            type="button"
            onClick={onSeeAll}
            className="text-muted-foreground hover:text-foreground shrink-0 cursor-pointer rounded-md text-sm font-medium outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30"
          >
            Ver tudo
          </button>
        ) : null}
      </div>

      <div className="group/shelf relative">
        <ul
          ref={listRef}
          className="-mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {children}
        </ul>

        <button
          type="button"
          onClick={() => scrollByDirection(-1)}
          disabled={!canScrollLeft}
          aria-label={`Rolar ${title} para a esquerda`}
          className={cn(
            "absolute top-[74px] left-2 z-10 hidden size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-border bg-background/95 text-foreground outline-none transition-[opacity,border-color,transform] duration-200 hover:border-foreground/30 active:scale-[.96] focus-visible:ring-4 focus-visible:ring-ring/30 sm:top-[82px] mouse:flex",
            canScrollLeft
              ? "opacity-0 mouse:group-hover/shelf:opacity-100 focus-visible:opacity-100"
              : "pointer-events-none opacity-0"
          )}
        >
          <ChevronLeft className="size-5" aria-hidden />
        </button>

        <button
          type="button"
          onClick={() => scrollByDirection(1)}
          disabled={!canScrollRight}
          aria-label={`Rolar ${title} para a direita`}
          className={cn(
            "absolute top-[74px] right-2 z-10 hidden size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-border bg-background/95 text-foreground outline-none transition-[opacity,border-color,transform] duration-200 hover:border-foreground/30 active:scale-[.96] focus-visible:ring-4 focus-visible:ring-ring/30 sm:top-[82px] mouse:flex",
            canScrollRight
              ? "opacity-0 mouse:group-hover/shelf:opacity-100 focus-visible:opacity-100"
              : "pointer-events-none opacity-0"
          )}
        >
          <ChevronRight className="size-5" aria-hidden />
        </button>
      </div>
    </section>
  );
}
