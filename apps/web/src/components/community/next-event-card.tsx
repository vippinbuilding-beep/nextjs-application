"use client";

import Link from "next/link";

import {
  formatCountdown,
  formatEventShortDay,
  formatEventTime,
} from "@/lib/member-events/format";
import type { EventHighlight } from "@/lib/member-events/highlight";
import { memberEventPath } from "@vippin/core/domain/member-event";
import { cn } from "@vippin/ui/lib/utils";

interface NextEventCardProps {
  highlight: EventHighlight;
  creatorSlug: string;
  now: Date;
  onNavigate?: () => void;
}

/** Cartão "Próximo evento" no topo da lista de canais. */
export function NextEventCard({
  highlight,
  creatorSlug,
  now,
  onNavigate,
}: NextEventCardProps) {
  if (!highlight) return null;
  const { event, live } = highlight;
  return (
    <Link
      href={memberEventPath(creatorSlug, event.slug)}
      onClick={onNavigate}
      className={cn(
        "bg-secondary text-secondary-foreground flex flex-col gap-1 rounded-2xl p-3 outline-none transition-opacity focus-visible:ring-4 focus-visible:ring-ring/30",
        "mouse:hover:opacity-90",
      )}
    >
      {live ? (
        <span className="flex items-center gap-2 text-sm font-semibold">
          <span
            className="bg-destructive size-2 shrink-0 animate-pulse rounded-full"
            aria-hidden
          />
          Ao vivo agora · Entrar
        </span>
      ) : (
        <span className="text-secondary-foreground/80 text-sm">Próximo evento</span>
      )}
      <span className="line-clamp-2 font-semibold break-words">
        {event.title}
      </span>
      {!live && (
        <span className="text-secondary-foreground/80 text-sm">
          <time dateTime={event.startsAt.toISOString()}>
            {formatEventShortDay(event.startsAt)},{" "}
            {formatEventTime(event.startsAt)}
          </time>
          , começa {formatCountdown(event.startsAt, now)}
        </span>
      )}
    </Link>
  );
}
