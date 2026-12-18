"use client";

import { CalendarDays } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useCommunity } from "@/components/community/community-context";
import {
  AgendaCalendar,
  type CalendarCursor,
} from "@/components/member-events/agenda-calendar";
import {
  AgendaViewControls,
  type AgendaViewMode,
} from "@/components/member-events/agenda-view-controls";
import { EventPhaseBadge } from "@/components/member-events/event-phase-badge";
import { MemberEventCover } from "@/components/member-events/member-event-cover";
import { MemberEventForm } from "@/components/member-events/member-event-form";
import { useNow } from "@/hooks/use-now";
import {
  buildMonthWeeks,
  calendarEmptyMessage,
  eventsInMonth,
  mergeAgendaEvents,
} from "@/lib/member-events/calendar";
import {
  formatCountdown,
  formatEventShortDay,
  formatEventTime,
  viewerTimeZoneNote,
} from "@/lib/member-events/format";
import { splitTodayEvent } from "@/lib/member-events/highlight";
import { toast } from "@/lib/toast";
import { getMemberEventPhase, memberEventPath } from "@vippin/core/domain/member-event";
import type { MemberPlan } from "@vippin/core/models/member-area";
import type { MemberEvent } from "@vippin/core/models/member-event";
import {
  memberAreaRepository,
  memberEventRepository,
} from "@vippin/supabase/factories/repository-factory";
import { Card } from "@vippin/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@vippin/ui/dialog";
import { cn } from "@vippin/ui/lib/utils";
import { Loading } from "@vippin/ui/loading";
import { Section } from "@vippin/ui/page-shell";

const MOBILE_BREAKPOINT_QUERY = "(max-width: 639px)";

function calendarGridRange(cursor: CalendarCursor): { from: Date; to: Date } {
  const weeks = buildMonthWeeks(cursor.year, cursor.month);
  const first = weeks[0]![0]!;
  const lastWeek = weeks[weeks.length - 1]!;
  const last = lastWeek[lastWeek.length - 1]!;
  return {
    from: new Date(first.year, first.month, first.day, 0, 0, 0, 0),
    to: new Date(last.year, last.month, last.day + 1, 0, 0, 0, 0),
  };
}

/** Member area agenda with monthly calendar (desktop default) and list view (mobile default). */
export function MemberAgendaView() {
  const { areaId, areaName, creatorSlug, isOwner } = useCommunity();
  const [upcoming, setUpcoming] = useState<MemberEvent[] | null>(null);
  const [past, setPast] = useState<MemberEvent[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [zoneNote, setZoneNote] = useState<string | null>(null);
  const [view, setView] = useState<AgendaViewMode>("calendar");
  const now = useNow(30_000);
  const [cursor, setCursor] = useState<CalendarCursor>(() => ({
    year: now.getFullYear(),
    month: now.getMonth(),
  }));
  const [calendarEvents, setCalendarEvents] = useState<MemberEvent[] | null>(null);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleDefaultStartsAt, setScheduleDefaultStartsAt] = useState<Date | undefined>(
    undefined,
  );
  const [scheduleInstance, setScheduleInstance] = useState(0);
  const [plans, setPlans] = useState<MemberPlan[] | null>(null);

  useEffect(() => {
    setPlans(null);
  }, [areaId]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia(MOBILE_BREAKPOINT_QUERY).matches) {
      setView("list");
    }
  }, []);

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
  }, [areaId, reloadKey]);

  // Calendar view fetches the visible grid range via listInRange; falls back to
  // upcoming + past silently if the backend stub is not implemented yet.
  useEffect(() => {
    if (view !== "calendar") return;
    let cancelled = false;
    const { from, to } = calendarGridRange(cursor);
    setCalendarLoading(true);
    memberEventRepository
      .listInRange(areaId, from, to)
      .then((list) => {
        if (!cancelled) {
          setCalendarEvents(list);
          setCalendarLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCalendarEvents(null);
          setCalendarLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [areaId, cursor, view, reloadKey]);

  const openScheduleDialog = useCallback(
    (defaultStartsAt?: Date) => {
      setScheduleDefaultStartsAt(defaultStartsAt);
      setScheduleInstance((n) => n + 1);
      setScheduleOpen(true);
      if (plans === null) {
        memberAreaRepository
          .listPlans(areaId)
          .then((list) => setPlans(list))
          .catch(() => setPlans([]));
      }
    },
    [areaId, plans],
  );

  const handleEventSaved = useCallback(() => {
    setScheduleOpen(false);
    setReloadKey((n) => n + 1);
    toast.success("Evento marcado");
  }, []);

  // Events that ended while the page was open move from upcoming to past.
  const stillUpcoming = (upcoming ?? []).filter(
    (event) => getMemberEventPhase(event, now) !== "ended",
  );
  const justEnded = (upcoming ?? []).filter((event) => getMemberEventPhase(event, now) === "ended");
  const { today, rest } = splitTodayEvent(stillUpcoming, now);
  const previous = [...justEnded.reverse(), ...past];

  const allEvents = useMemo(
    () => mergeAgendaEvents(upcoming ?? [], past),
    [upcoming, past],
  );
  const displayedCalendarEvents = calendarEvents ?? allEvents;

  const emptyMessage = calendarEmptyMessage(isOwner, false);

  const showHeaderControls = view === "list" || loadError !== null || upcoming === null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-5 py-8 sm:px-8 sm:py-10">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl font-semibold tracking-[-0.025em] sm:text-4xl">Agenda</h1>
            <p className="text-muted-foreground text-base sm:text-lg">
              Encontros ao vivo de {areaName}. O link da chamada libera 15 minutos antes.
            </p>
            {view === "list" && zoneNote && (
              <p className="text-muted-foreground text-sm">{zoneNote}.</p>
            )}
          </div>
          {showHeaderControls && (
            <div className="shrink-0">
              <AgendaViewControls
                view={view}
                onViewChange={setView}
                isOwner={isOwner}
                onCreateEvent={isOwner ? () => openScheduleDialog() : undefined}
              />
            </div>
          )}
        </header>

        {loadError ? (
          <p className="text-destructive" role="alert">
            {loadError}
          </p>
        ) : upcoming === null ? (
          <Loading className="text-muted-foreground size-6" />
        ) : view === "calendar" ? (
          <div className="flex flex-col gap-6">
            <AgendaCalendar
              events={displayedCalendarEvents}
              creatorSlug={creatorSlug}
              now={now}
              isOwner={isOwner}
              view={view}
              onViewChange={setView}
              cursor={cursor}
              onCursorChange={setCursor}
              loading={calendarLoading}
              onCreateEvent={isOwner ? () => openScheduleDialog() : undefined}
              onScheduleDay={isOwner ? openScheduleDialog : undefined}
            />
            {eventsInMonth(displayedCalendarEvents, cursor.year, cursor.month).length === 0
              && !calendarLoading && (
              <p className="text-muted-foreground text-base">
                {calendarEmptyMessage(isOwner, allEvents.length > 0)}
              </p>
            )}
          </div>
        ) : (
          <div className="flex max-w-3xl flex-col gap-12">
            {today && <TodayEvent event={today} creatorSlug={creatorSlug} now={now} />}
            {(rest.length > 0 || !today) && (
              <Section title="Próximos">
                {stillUpcoming.length === 0 ? (
                  <div className="flex flex-col items-start gap-3">
                    <span className="bg-card border-border text-foreground flex size-12 items-center justify-center rounded-2xl border">
                      <CalendarDays className="size-5" aria-hidden />
                    </span>
                    <p className="text-muted-foreground text-lg">{emptyMessage}</p>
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
          </div>
        )}

        {isOwner && (
          <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
            <DialogContent className="max-w-2xl">
              <DialogHeader>
                <DialogTitle>Novo evento</DialogTitle>
                <DialogDescription>
                  Defina data, hora e acesso. Seus membros recebem um aviso assim que salvar.
                </DialogDescription>
              </DialogHeader>
              {plans === null ? (
                <div className="flex items-center justify-center py-10">
                  <Loading className="text-muted-foreground size-6" />
                </div>
              ) : (
                <MemberEventForm
                  key={scheduleInstance}
                  areaId={areaId}
                  plans={plans}
                  event={null}
                  meetUrl={null}
                  defaultStartsAt={scheduleDefaultStartsAt}
                  onSaved={handleEventSaved}
                />
              )}
            </DialogContent>
          </Dialog>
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
              className="interactive-press group -mx-3 flex items-center gap-4 rounded-2xl p-3 outline-none transition-colors hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30 sm:gap-5"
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

/** Highlight card for today's event (or an event whose call link is already open). */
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
    <Card variant="outline" className="bg-card p-0">
      <Link
        href={memberEventPath(creatorSlug, event.slug)}
        className="interactive-press flex flex-col gap-4 rounded-3xl p-4 outline-none transition-colors hover:bg-accent/40 focus-visible:ring-4 focus-visible:ring-ring/30 sm:p-5"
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
