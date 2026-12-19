"use client";

import Link from "next/link";

import { LiveJoinLink } from "@/components/member-events/live-join-link";
import { MemberEventArt } from "@/components/member-events/member-event-art";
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
  now,
  onNavigate,
}: NextEventCardProps) {
  const highlight = nextEventHighlight(events, now);
  if (!highlight) {
    return (
      <section aria-label="Lives" className="flex flex-col gap-1.5">
        <p className="text-sm font-semibold text-foreground">Próxima live</p>
        <p className="text-sm text-muted-foreground">Nenhuma live marcada por enquanto.</p>
        <Link
          href={memberAgendaPath(creatorSlug)}
          onClick={onNavigate}
          className="text-link mt-1 w-fit rounded-md text-sm font-medium outline-none hover:underline focus-visible:ring-4 focus-visible:ring-ring/30"
        >
          Ver agenda
        </Link>
      </section>
    );
  }

  const { event, live } = highlight;
  const eventHref = memberEventPath(creatorSlug, event.slug);
  const later = events
    .filter((item) => {
      const phase = getMemberEventPhase(item, now);
      return item.id !== event.id && (phase === "upcoming" || phase === "open");
    })
    .slice(0, 3);

  return (
    <section aria-label="Lives" className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <p className="text-sm font-semibold text-foreground">
          {live ? "Ao vivo agora" : "Próxima live"}
        </p>

        <div className="group relative flex flex-col gap-3">
          <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 transition-[border-color] duration-200 mouse:group-hover:border-white/25">
            <div className="size-full transition-transform duration-300 ease-spring-soft mouse:group-hover:scale-[1.03]">
              <MemberEventArt
                eventId={event.id}
                coverPath={event.coverPath}
                fallbackTitle={event.title}
                ringSize="md"
                aspectClassName="size-full"
                sizes="260px"
                className="rounded-none"
              />
            </div>

            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/85 via-black/35 to-transparent"
            />

            <div className="pointer-events-none absolute bottom-2.5 left-3 z-10 flex items-center gap-1.5 text-xs font-medium text-white">
              {live ? (
                <>
                  <span className="bg-member-live size-2 rounded-full" aria-hidden />
                  <span>Ao vivo</span>
                </>
              ) : (
                <span>{formatEventShortDay(event.startsAt)}</span>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <h2 className="line-clamp-2 text-base font-semibold leading-snug text-foreground break-words">
              <Link
                href={eventHref}
                onClick={onNavigate}
                className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:underline"
              >
                {event.title}
              </Link>
            </h2>
            <time
              dateTime={event.startsAt.toISOString()}
              className="text-sm text-muted-foreground"
            >
              {formatEventShortDay(event.startsAt)} às {formatEventTime(event.startsAt)}
            </time>
          </div>

          {live ? (
            <LiveJoinLink
              event={event}
              creatorSlug={creatorSlug}
              onNavigate={onNavigate}
              className="relative z-10 w-full"
            />
          ) : (
            <div className="relative z-10">
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-8 border-border bg-card px-3.5 text-xs font-medium text-foreground shadow-none hover:bg-accent"
              >
                <Link href={eventHref} onClick={onNavigate}>
                  Me lembra
                </Link>
              </Button>
            </div>
          )}
        </div>
      </div>

      {later.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-muted-foreground">Depois</h3>
          <ul className="flex flex-col gap-1">
            {later.map((item) => (
              <li key={item.id}>
                <Link
                  href={memberEventPath(creatorSlug, item.slug)}
                  onClick={onNavigate}
                  className="group -mx-2 flex items-center gap-3 rounded-xl p-2 outline-none transition-colors hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30"
                >
                  <div className="w-20 shrink-0 overflow-hidden rounded-lg border border-white/10 transition-[border-color] duration-200 mouse:group-hover:border-white/25">
                    <MemberEventArt
                      eventId={item.id}
                      coverPath={item.coverPath}
                      ringSize="sm"
                      sizes="80px"
                      className="rounded-none"
                    />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="line-clamp-2 text-sm font-medium leading-snug text-foreground break-words">
                      {item.title}
                    </span>
                    <time
                      className="text-xs text-muted-foreground"
                      dateTime={item.startsAt.toISOString()}
                    >
                      {formatEventShortDay(item.startsAt)}
                    </time>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
