"use client";

import Link from "next/link";

import { LiveJoinLink } from "@/components/member-events/live-join-link";
import { formatEventShortDay, formatEventTime } from "@/lib/member-events/format";
import { nextEventHighlight } from "@/lib/member-events/highlight";
import {
  getMemberEventPhase,
  memberAgendaPath,
  memberEventPath,
} from "@vippin/core/domain/member-event";
import type { MemberEvent } from "@vippin/core/models/member-event";
import { Button } from "@vippin/ui/button";

interface NextEventCardProps {
  events: MemberEvent[];
  creatorSlug: string;
  creatorName: string;
  now: Date;
  onNavigate: () => void;
}

export function NextEventCard({
  events,
  creatorSlug,
  creatorName,
  now,
  onNavigate,
}: NextEventCardProps) {
  const highlight = nextEventHighlight(events, now);
  if (!highlight) {
    return (
      <section aria-label="Lives" className="bg-card flex flex-col gap-2 rounded-3xl p-4">
        <p className="text-sm font-medium">Próxima live</p>
        <p className="text-muted-foreground text-sm">Nenhuma live marcada por enquanto.</p>
        <Link
          href={memberAgendaPath(creatorSlug)}
          onClick={onNavigate}
          className="text-link w-fit rounded-md text-sm font-medium outline-none hover:underline focus-visible:ring-4 focus-visible:ring-ring/30"
        >
          Ver agenda
        </Link>
      </section>
    );
  }
  const { event, live } = highlight;
  const later = events
    .filter((item) => {
      const phase = getMemberEventPhase(item, now);
      return item.id !== event.id && (phase === "upcoming" || phase === "open");
    })
    .slice(0, 3);

  return (
    <section aria-label="Lives">
      <div className="bg-card flex flex-col gap-3 rounded-3xl p-4">
        <p className="flex items-center gap-2 text-sm font-medium">
          <span className="bg-member-live size-2 rounded-full" aria-hidden />
          {live ? "Ao vivo agora" : "Próxima live"}
        </p>
        <h2 className="text-xl leading-tight font-semibold wrap-anywhere">{event.title}</h2>
        <div className="text-muted-foreground text-sm">
          <p className="truncate">{creatorName}</p>
          <time dateTime={event.startsAt.toISOString()}>
            {formatEventShortDay(event.startsAt)} às {formatEventTime(event.startsAt)}
          </time>
        </div>
        {live ? (
          <LiveJoinLink event={event} creatorSlug={creatorSlug} onNavigate={onNavigate} />
        ) : (
          <Button asChild variant="outline" className="min-h-10">
            <Link href={memberEventPath(creatorSlug, event.slug)} onClick={onNavigate}>
              Me lembra
            </Link>
          </Button>
        )}
      </div>
      {later.length > 0 && (
        <div className="mt-6">
          <h3 className="text-muted-foreground mb-2 text-sm font-medium">Depois</h3>
          {later.map((item) => (
            <Link
              key={item.id}
              href={memberEventPath(creatorSlug, item.slug)}
              onClick={onNavigate}
              className="hover:bg-accent -mx-2 flex min-h-10 flex-col rounded-xl p-2 text-sm outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30"
            >
              <span className="truncate font-medium">{item.title}</span>
              <time className="text-muted-foreground" dateTime={item.startsAt.toISOString()}>
                {formatEventShortDay(item.startsAt)}
              </time>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
