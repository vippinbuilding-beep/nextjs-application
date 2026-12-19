"use client";

import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";

import {
  AgendaViewControls,
  type AgendaViewMode,
} from "@/components/member-events/agenda-view-controls";
import { getMemberEventCoverUrl } from "@/components/member-events/member-event-cover";
import {
  WEEKDAY_LABELS,
  buildMonthWeeks,
  formatMonthHeading,
  groupEventsByDay,
  scheduleStartForDay,
  toLocalDayKey,
} from "@/lib/member-events/calendar";
import { formatEventTime } from "@/lib/member-events/format";
import {
  getMemberEventPhase,
  memberEventPath,
} from "@vippin/core/domain/member-event";
import type { MemberEvent } from "@vippin/core/models/member-event";
import { cn } from "@vippin/ui/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@vippin/ui/popover";

export interface CalendarCursor {
  year: number;
  month: number;
}

interface AgendaCalendarProps {
  events: MemberEvent[];
  creatorSlug: string;
  now: Date;
  isOwner: boolean;
  view: AgendaViewMode;
  onViewChange: (view: AgendaViewMode) => void;
  cursor: CalendarCursor;
  onCursorChange: (next: CalendarCursor) => void;
  loading?: boolean;
  /** Discreet timezone note shown only when the visitor is outside Brasília time. */
  timeZoneNote?: string | null;
  onCreateEvent?: () => void;
  onScheduleDay?: (startsAt: Date) => void;
}

const MAX_VISIBLE_DESKTOP_EVENTS = 2;
const MAX_MOBILE_DOTS = 3;

const NAV_ICON_BUTTON_CLASS =
  "interactive-press inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30";

/**
 * Open monthly calendar grid for the member area agenda.
 * Desktop cells display readable event cards (time + up to 2 title lines,
 * optional cover strip, overflow "+N" popover); mobile cells collapse to
 * compact day numbers with dots and a tap-to-inspect list below the grid.
 */
export function AgendaCalendar({
  events,
  creatorSlug,
  now,
  isOwner,
  view,
  onViewChange,
  cursor,
  onCursorChange,
  loading = false,
  timeZoneNote = null,
  onCreateEvent,
  onScheduleDay,
}: AgendaCalendarProps) {
  const [selectedMobileDay, setSelectedMobileDay] = useState<string | null>(null);
  const [hasNavigated, setHasNavigated] = useState(false);

  const todayKey = useMemo(() => toLocalDayKey(now), [now]);
  const weeks = useMemo(
    () => buildMonthWeeks(cursor.year, cursor.month),
    [cursor.year, cursor.month],
  );
  const eventsByDay = useMemo(() => groupEventsByDay(events), [events]);

  function navigateTo(next: CalendarCursor) {
    if (next.year !== cursor.year || next.month !== cursor.month) {
      setHasNavigated(true);
    }
    setSelectedMobileDay(null);
    onCursorChange(next);
  }

  function goToPreviousMonth() {
    navigateTo(
      cursor.month === 0
        ? { year: cursor.year - 1, month: 11 }
        : { year: cursor.year, month: cursor.month - 1 },
    );
  }

  function goToNextMonth() {
    navigateTo(
      cursor.month === 11
        ? { year: cursor.year + 1, month: 0 }
        : { year: cursor.year, month: cursor.month + 1 },
    );
  }

  function goToToday() {
    navigateTo({ year: now.getFullYear(), month: now.getMonth() });
  }

  function scheduleForDayKey(dayKey: string) {
    if (!onScheduleDay) return;
    const startsAt = scheduleStartForDay(dayKey, now);
    if (startsAt) onScheduleDay(startsAt);
  }

  const selectedDayEvents = selectedMobileDay ? (eventsByDay.get(selectedMobileDay) ?? []) : [];
  const monthKey = `${cursor.year}-${cursor.month}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
            {formatMonthHeading(cursor.year, cursor.month)}
          </h2>
          {timeZoneNote && (
            <p className="text-[13px] text-muted-foreground">{timeZoneNote}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={goToPreviousMonth}
              aria-label="Mês anterior"
              className={NAV_ICON_BUTTON_CLASS}
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>

            <button
              type="button"
              onClick={goToNextMonth}
              aria-label="Próximo mês"
              className={NAV_ICON_BUTTON_CLASS}
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>

          <button
            type="button"
            onClick={goToToday}
            className="interactive-press inline-flex h-10 cursor-pointer items-center justify-center rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30"
          >
            Hoje
          </button>

          <AgendaViewControls
            view={view}
            onViewChange={onViewChange}
            isOwner={isOwner}
            onCreateEvent={onCreateEvent}
          />
        </div>
      </div>

      <div className="flex flex-col">
        <div className="grid grid-cols-7 gap-x-1 pb-2.5 sm:gap-x-3">
          {WEEKDAY_LABELS.map((label) => (
            <div
              key={label}
              className="text-center text-[13px] font-medium text-muted-foreground sm:px-1 sm:text-left"
            >
              {label}
            </div>
          ))}
        </div>

        <div
          key={monthKey}
          aria-busy={loading || undefined}
          className={cn(
            "flex flex-col transition-opacity duration-250",
            hasNavigated && "animate-in fade-in-0 duration-250",
            loading && "opacity-50",
          )}
        >
          {weeks.map((week) => (
            <div
              key={week[0]!.key}
              className="grid grid-cols-7 gap-x-1 border-t border-border/70 py-2 sm:gap-x-3 sm:py-3"
            >
              {week.map((cell) => {
                const isToday = cell.key === todayKey;
                // Today late at night has no full hour left: not offered.
                const canSchedule =
                  isOwner && Boolean(onScheduleDay) && scheduleStartForDay(cell.key, now) !== null;
                const dayEvents = eventsByDay.get(cell.key) ?? [];
                const visibleDesktopEvents = dayEvents.slice(0, MAX_VISIBLE_DESKTOP_EVENTS);
                const hiddenDesktopCount = dayEvents.length - visibleDesktopEvents.length;
                const isSelectedMobile = selectedMobileDay === cell.key;

                return (
                  <div
                    key={cell.key}
                    className={cn(
                      "group/day min-w-0 sm:min-h-[124px]",
                      isSelectedMobile && "rounded-xl bg-card sm:rounded-none sm:bg-transparent",
                    )}
                  >
                    {/* Desktop: open day cell with readable event cards. */}
                    {dayEvents.length === 0 && canSchedule ? (
                      <button
                        type="button"
                        onClick={() => scheduleForDayKey(cell.key)}
                        aria-label={`Agendar evento no dia ${cell.day}`}
                        className="hidden size-full cursor-pointer flex-col items-start rounded-[10px] p-1 text-left outline-none transition-colors duration-200 mouse:hover:bg-card/60 focus-visible:ring-2 focus-visible:ring-ring/40 sm:flex"
                      >
                        <span className="flex w-full items-center justify-between gap-1">
                          <DayNumber
                            day={cell.day}
                            isToday={isToday}
                            inCurrentMonth={cell.inCurrentMonth}
                          />
                          <Plus
                            className="size-3.5 text-muted-foreground opacity-0 transition-opacity duration-200 mouse:group-hover/day:opacity-100"
                            aria-hidden
                          />
                        </span>
                      </button>
                    ) : (
                      <div className="hidden h-full flex-col sm:flex">
                        <div className="flex items-center justify-between gap-1 px-0.5">
                          <DayNumber
                            day={cell.day}
                            isToday={isToday}
                            inCurrentMonth={cell.inCurrentMonth}
                          />
                          {canSchedule && dayEvents.length > 0 && (
                            <button
                              type="button"
                              onClick={() => scheduleForDayKey(cell.key)}
                              aria-label={`Agendar evento no dia ${cell.day}`}
                              title="Agendar neste dia"
                              className="interactive-press inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground opacity-0 outline-none transition-[opacity,background-color,color] duration-200 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/40 mouse:hover:bg-accent mouse:hover:text-foreground mouse:group-hover/day:opacity-100"
                            >
                              <Plus className="size-3.5" aria-hidden />
                            </button>
                          )}
                        </div>

                        {dayEvents.length > 0 && (
                          <div className="mt-2 flex flex-col gap-1.5">
                            <ul className="flex flex-col gap-1.5">
                              {visibleDesktopEvents.map((event) => (
                                <li key={event.id} className="min-w-0">
                                  <DesktopEventCard
                                    event={event}
                                    creatorSlug={creatorSlug}
                                    now={now}
                                  />
                                </li>
                              ))}
                            </ul>

                            {hiddenDesktopCount > 0 && (
                              <Popover>
                                <PopoverTrigger asChild>
                                  <button
                                    type="button"
                                    aria-label={`Ver mais ${hiddenDesktopCount} ${hiddenDesktopCount === 1 ? "evento" : "eventos"} do dia ${cell.day}`}
                                    className="w-fit cursor-pointer rounded-[6px] px-1.5 py-0.5 text-[13px] font-medium text-muted-foreground outline-none transition-colors duration-200 mouse:hover:bg-card mouse:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
                                  >
                                    +{hiddenDesktopCount}
                                  </button>
                                </PopoverTrigger>
                                <PopoverContent align="start" className="w-64 p-2">
                                  <ul className="flex flex-col gap-1.5">
                                    {dayEvents.map((event) => (
                                      <li key={event.id} className="min-w-0">
                                        <DesktopEventCard
                                          event={event}
                                          creatorSlug={creatorSlug}
                                          now={now}
                                          showCover={false}
                                        />
                                      </li>
                                    ))}
                                  </ul>
                                </PopoverContent>
                              </Popover>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Mobile: compact day number with subtle dots below days that have events. */}
                    {dayEvents.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedMobileDay((prev) => (prev === cell.key ? null : cell.key))
                        }
                        aria-label={`Ver ${dayEvents.length} ${dayEvents.length === 1 ? "evento" : "eventos"} do dia ${cell.day}`}
                        aria-expanded={isSelectedMobile}
                        className="flex min-h-12 w-full cursor-pointer flex-col items-center justify-start gap-1 rounded-xl py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:hidden"
                      >
                        <DayNumber
                          day={cell.day}
                          isToday={isToday}
                          inCurrentMonth={cell.inCurrentMonth}
                        />
                        <span className="flex items-center justify-center gap-1">
                          {dayEvents.slice(0, MAX_MOBILE_DOTS).map((event) => {
                            const phase = getMemberEventPhase(event, now);
                            return (
                              <span
                                key={event.id}
                                className={cn(
                                  "size-1.5 rounded-full",
                                  phase === "live"
                                    ? "bg-member-live"
                                    : phase === "ended" || phase === "cancelled"
                                      ? "bg-muted-foreground/60"
                                      : "bg-foreground",
                                )}
                              />
                            );
                          })}
                        </span>
                      </button>
                    ) : canSchedule ? (
                      <button
                        type="button"
                        onClick={() => scheduleForDayKey(cell.key)}
                        aria-label={`Agendar evento no dia ${cell.day}`}
                        className="flex min-h-12 w-full cursor-pointer flex-col items-center justify-start rounded-xl py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:hidden"
                      >
                        <DayNumber
                          day={cell.day}
                          isToday={isToday}
                          inCurrentMonth={cell.inCurrentMonth}
                        />
                      </button>
                    ) : (
                      <div className="flex min-h-12 flex-col items-center justify-start py-1 sm:hidden">
                        <DayNumber
                          day={cell.day}
                          isToday={isToday}
                          inCurrentMonth={cell.inCurrentMonth}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Mobile tap-to-inspect list for the selected calendar day. */}
      {selectedDayEvents.length > 0 && (
        <div className="rounded-2xl bg-card p-3 sm:hidden">
          <ul className="flex flex-col gap-1.5">
            {selectedDayEvents.map((event) => {
              const phase = getMemberEventPhase(event, now);
              return (
                <li key={event.id}>
                  <Link
                    href={memberEventPath(creatorSlug, event.slug)}
                    className="interactive-press flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm text-foreground outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30"
                  >
                    {phase === "live" && (
                      <span
                        className="size-2 shrink-0 rounded-full bg-member-live"
                        aria-label="Ao vivo"
                      />
                    )}
                    <span className="shrink-0 text-[13px] font-medium text-muted-foreground tabular-nums">
                      {formatEventTime(event.startsAt)}
                    </span>
                    <span
                      className={cn(
                        "min-w-0 truncate font-medium",
                        phase === "cancelled" && "text-muted-foreground line-through",
                        phase === "ended" && "text-muted-foreground",
                      )}
                    >
                      {event.title}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {isOwner &&
            selectedMobileDay &&
            onScheduleDay &&
            scheduleStartForDay(selectedMobileDay, now) !== null && (
              <button
                type="button"
                onClick={() => scheduleForDayKey(selectedMobileDay)}
                className="interactive-press mt-2.5 flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-border bg-background/60 px-3 text-sm font-medium text-foreground outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30"
              >
                <Plus className="size-4" aria-hidden />
                Agendar neste dia
              </button>
            )}
        </div>
      )}
    </div>
  );
}

function DesktopEventCard({
  event,
  creatorSlug,
  now,
  showCover = true,
}: {
  event: MemberEvent;
  creatorSlug: string;
  now: Date;
  showCover?: boolean;
}) {
  const phase = getMemberEventPhase(event, now);
  const timeLabel = formatEventTime(event.startsAt);
  const coverUrl =
    showCover && event.coverPath ? getMemberEventCoverUrl(event.id, event.coverPath) : null;

  return (
    <Link
      href={memberEventPath(creatorSlug, event.slug)}
      title={`${timeLabel} — ${event.title}`}
      className="interactive-press flex min-w-0 flex-col overflow-hidden rounded-[8px] bg-card outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      {coverUrl && (
        <span className="relative block h-9 w-full overflow-hidden">
          <Image
            src={coverUrl}
            alt=""
            fill
            sizes="160px"
            unoptimized
            className="object-cover"
          />
        </span>
      )}
      <span className="flex min-w-0 flex-col gap-0.5 px-2.5 py-2">
        <span className="flex items-center gap-1.5 text-[13px] font-medium leading-tight text-muted-foreground tabular-nums">
          {phase === "live" && (
            <span
              className="size-1.5 shrink-0 rounded-full bg-member-live"
              aria-label="Ao vivo"
            />
          )}
          <span>{timeLabel}</span>
        </span>
        <span
          className={cn(
            "line-clamp-2 text-[13px] font-medium leading-[1.3] text-foreground break-words",
            phase === "cancelled" && "text-muted-foreground line-through",
            phase === "ended" && "text-muted-foreground",
          )}
        >
          {event.title}
        </span>
      </span>
    </Link>
  );
}

function DayNumber({
  day,
  isToday,
  inCurrentMonth,
}: {
  day: number;
  isToday: boolean;
  inCurrentMonth: boolean;
}) {
  if (isToday) {
    return (
      <span
        aria-current="date"
        className="inline-flex size-7 items-center justify-center rounded-full bg-foreground text-[15px] font-semibold text-background tabular-nums"
      >
        {day}
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex size-7 items-center justify-center text-[15px] font-medium tabular-nums sm:w-auto sm:justify-start sm:px-0.5",
        inCurrentMonth ? "text-foreground" : "text-muted-foreground/35",
      )}
    >
      {day}
    </span>
  );
}
