"use client";

import { CalendarDays, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { useCommunity } from "@/components/community/community-context";
import { EventPhaseBadge } from "@/components/member-events/event-phase-badge";
import { MemberEventCover } from "@/components/member-events/member-event-cover";
import { splitTodayEvent } from "@/lib/member-events/highlight";
import { useNow } from "@/hooks/use-now";
import {
  formatCountdown,
  formatEventShortDay,
  formatEventTime,
  viewerTimeZoneNote,
} from "@/lib/member-events/format";
import { getMemberEventPhase, memberEventPath } from "@vippin/core/domain/member-event";
import type { MemberEvent } from "@vippin/core/models/member-event";
import { memberEventRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import { cn } from "@vippin/ui/lib/utils";
import { Section } from "@vippin/ui/page-shell";
import { Loading } from "@vippin/ui/loading";

/** Agenda da área: próximos (do mais perto) e anteriores (do mais recente). */
export function MemberAgendaView() {
  const { areaId, areaName, creatorSlug, isOwner } = useCommunity();
  const [upcoming, setUpcoming] = useState<MemberEvent[] | null>(null);
  const [past, setPast] = useState<MemberEvent[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [zoneNote, setZoneNote] = useState<string | null>(null);
  const now = useNow(30_000);

  useEffect(() => {
    setZoneNote(viewerTimeZoneNote());
    let cancelled = false;
    (async () => {
      try {
        const [next, previous] = await Promise.all([
          memberEventRepository.listUpcoming(areaId),
          memberEventRepository.listPast(areaId),
        ]);
        if (cancelled) return;
        setUpcoming(next);
        setPast(previous);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Não foi possível carregar a agenda.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [areaId]);

  // Evento que acabou enquanto a página estava aberta passa para "Anteriores".
  const stillUpcoming = (upcoming ?? []).filter(
    (event) => getMemberEventPhase(event, now) !== "ended",
  );
  const justEnded = (upcoming ?? []).filter((event) => getMemberEventPhase(event, now) === "ended");
  const { today, rest } = splitTodayEvent(stillUpcoming, now);
  const previous = [...justEnded.reverse(), ...past];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-14 px-5 py-8 sm:px-8 sm:py-10">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl font-semibold tracking-[-0.025em] sm:text-4xl">Agenda</h1>
            <p className="text-muted-foreground text-base sm:text-lg">
              Encontros ao vivo de {areaName}. O link da chamada libera 15 minutos antes.
            </p>
            {zoneNote && <p className="text-muted-foreground text-sm">{zoneNote}.</p>}
          </div>
          {isOwner && (
            <Button asChild className="shrink-0">
              <Link href="/painel/membros/eventos/novo">
                <Plus className="size-4" />
                Novo evento
              </Link>
            </Button>
          )}
        </header>

        {loadError ? (
          <p className="text-destructive" role="alert">
            {loadError}
          </p>
        ) : upcoming === null ? (
          <Loading className="text-muted-foreground size-6" />
        ) : (
          <>
            {today && <TodayEvent event={today} creatorSlug={creatorSlug} now={now} />}
            {(rest.length > 0 || !today) && (
              <Section title="Próximos">
                {stillUpcoming.length === 0 ? (
                  <div className="flex flex-col items-start gap-3">
                    <span className="bg-secondary text-secondary-foreground flex size-12 items-center justify-center rounded-2xl">
                      <CalendarDays className="size-5" aria-hidden />
                    </span>
                    <p className="text-muted-foreground text-lg">
                      {isOwner
                        ? "Nenhum evento marcado. Agende o primeiro e seus membros recebem um aviso."
                        : "Nenhum evento marcado por enquanto. Você recebe um aviso quando sair o próximo."}
                    </p>
                  </div>
                ) : (
                  <EventList events={rest} creatorSlug={creatorSlug} now={now} />
                )}
              </Section>
            )}

            {previous.length > 0 && (
              <Section title="Anteriores">
                <EventList events={previous} creatorSlug={creatorSlug} now={now} muted />
              </Section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function EventList({
  events,
  creatorSlug,
  now,
  muted = false,
}: {
  events: MemberEvent[];
  creatorSlug: string;
  now: Date;
  muted?: boolean;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {events.map((event) => {
        const phase = getMemberEventPhase(event, now);
        return (
          <li key={event.id}>
            <Link
              href={memberEventPath(creatorSlug, event.slug)}
              className="group -mx-3 flex items-center gap-4 rounded-2xl p-3 outline-none transition-colors hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30 sm:gap-5"
            >
              <MemberEventCover
                eventId={event.id}
                coverPath={event.coverPath}
                className={cn("w-28 shrink-0 rounded-xl sm:w-40", muted && "opacity-80")}
                sizes="160px"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="text-muted-foreground text-sm">
                  <time dateTime={event.startsAt.toISOString()}>
                    {formatEventShortDay(event.startsAt)}, {formatEventTime(event.startsAt)}
                  </time>
                </p>
                <p
                  className={cn(
                    "line-clamp-2 text-lg font-semibold break-words",
                    phase === "cancelled" && "text-muted-foreground line-through",
                  )}
                >
                  {event.title}
                </p>
                {phase === "upcoming" ? (
                  <p className="text-muted-foreground text-sm">
                    Começa {formatCountdown(event.startsAt, now)}
                  </p>
                ) : (
                  <EventPhaseBadge phase={phase} className="mt-1 px-2.5 py-0.5 text-xs" />
                )}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Evento de hoje (ou com o link liberado), em destaque acima da lista. */
function TodayEvent({
  event,
  creatorSlug,
  now,
}: {
  event: MemberEvent;
  creatorSlug: string;
  now: Date;
}) {
  const phase = getMemberEventPhase(event, now);
  return (
    <Card variant="surface" className="p-0">
      <Link
        href={memberEventPath(creatorSlug, event.slug)}
        className="flex flex-col gap-4 rounded-3xl p-4 outline-none focus-visible:ring-4 focus-visible:ring-ring/30 sm:p-5"
      >
        <MemberEventCover
          eventId={event.id}
          coverPath={event.coverPath}
          className="w-full rounded-2xl"
          sizes="(min-width: 768px) 720px, 100vw"
        />
        <div className="flex flex-col gap-1.5">
          <p className="text-muted-foreground text-sm">
            Hoje,{" "}
            <time dateTime={event.startsAt.toISOString()}>{formatEventTime(event.startsAt)}</time>
          </p>
          <p className="text-2xl font-semibold break-words">{event.title}</p>
          {phase === "upcoming" ? (
            <p className="text-muted-foreground text-sm">
              Começa {formatCountdown(event.startsAt, now)}
            </p>
          ) : (
            <EventPhaseBadge phase={phase} className="mt-1 w-fit px-2.5 py-0.5 text-xs" />
          )}
        </div>
      </Link>
    </Card>
  );
}
