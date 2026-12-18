"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import {
  AgendaViewControls,
  type AgendaViewMode,
} from "@/components/member-events/agenda-view-controls";
import {
  WEEKDAY_LABELS,
  buildMonthWeeks,
  formatCalendarClock,
  formatMonthHeading,
  groupEventsByDay,
  toLocalDayKey,
} from "@/lib/member-events/calendar";
import { formatEventTime } from "@/lib/member-events/format";
import { getMemberEventPhase, memberEventPath } from "@vippin/core/domain/member-event";
import type { MemberEvent } from "@vippin/core/models/member-event";
import { cn } from "@vippin/ui/lib/utils";

interface AgendaCalendarProps {
  events: MemberEvent[];
  creatorSlug: string;
  now: Date;
  isOwner: boolean;
  view: AgendaViewMode;
  onViewChange: (view: AgendaViewMode) => void;
}

/**
 * Monthly calendar grid for the member area agenda.
 * Desktop cells display event chips (time + truncated title); mobile cells
 * display compact dots per event with tap-to-inspect below the grid.
 */
export function AgendaCalendar({
  events,
  creatorSlug,
  now,
  isOwner,
  view,
  onViewChange,
}: AgendaCalendarProps) {
  const [cursor, setCursor] = useState(() => ({
    year: now.getFullYear(),
    month: now.getMonth(),
  }));
  const [clockLabel, setClockLabel] = useState<string | null>(null);
  const [selectedMobileDay, setSelectedMobileDay] = useState<string | null>(null);

  useEffect(() => {
    setClockLabel(formatCalendarClock(now));
  }, [now]);

  const todayKey = useMemo(() => toLocalDayKey(now), [now]);
  const weeks = useMemo(
    () => buildMonthWeeks(cursor.year, cursor.month),
    [cursor.year, cursor.month],
  );
  const eventsByDay = useMemo(() => groupEventsByDay(events), [events]);

  function goToPreviousMonth() {
    setSelectedMobileDay(null);
    setCursor((prev) =>
      prev.month === 0
        ? { year: prev.year - 1, month: 11 }
        : { year: prev.year, month: prev.month - 1 },
    );
  }

  function goToNextMonth() {
    setSelectedMobileDay(null);
    setCursor((prev) =>
      prev.month === 11
        ? { year: prev.year + 1, month: 0 }
        : { year: prev.year, month: prev.month + 1 },
    );
  }

  function goToToday() {
    setSelectedMobileDay(null);
    setCursor({ year: now.getFullYear(), month: now.getMonth() });
  }

  const selectedDayEvents = selectedMobileDay ? (eventsByDay.get(selectedMobileDay) ?? []) : [];

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-3xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5 sm:py-4">
          <button
            type="button"
            onClick={goToToday}
            className="interactive-press inline-flex h-9 items-center justify-center rounded-full border border-border bg-background/60 px-4 text-sm font-medium text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30"
          >
            Hoje
          </button>

          <div className="order-3 flex w-full flex-col items-center sm:order-none sm:w-auto">
            <div className="flex items-center gap-2 sm:gap-4">
              <button
                type="button"
                onClick={goToPreviousMonth}
                aria-label="Mês anterior"
                className="interactive-press inline-flex size-8 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-4 focus-visible:ring-ring/30"
              >
                <ChevronLeft className="size-4" aria-hidden />
              </button>

              <h2 className="min-w-40 text-center text-base font-semibold text-foreground sm:min-w-48 sm:text-lg">
                {formatMonthHeading(cursor.year, cursor.month)}
              </h2>

              <button
                type="button"
                onClick={goToNextMonth}
                aria-label="Próximo mês"
                className="interactive-press inline-flex size-8 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-4 focus-visible:ring-ring/30"
              >
                <ChevronRight className="size-4" aria-hidden />
              </button>
            </div>

            <p className="min-h-4 text-xs text-muted-foreground">{clockLabel ?? ""}</p>
          </div>

          <AgendaViewControls view={view} onViewChange={onViewChange} isOwner={isOwner} />
        </div>

        <div className="grid grid-cols-7 border-b border-border">
          {WEEKDAY_LABELS.map((label) => (
            <div
              key={label}
              className="border-r border-border py-2.5 text-center text-xs font-medium text-muted-foreground last:border-r-0 sm:text-sm"
            >
              {label}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {weeks.map((week, weekIndex) => {
            const isLastWeek = weekIndex === weeks.length - 1;
            return week.map((cell, dayIndex) => {
              const isToday = cell.key === todayKey;
              const isLastColumn = dayIndex === 6;
              const dayEvents = eventsByDay.get(cell.key) ?? [];
              const isSelectedMobile = selectedMobileDay === cell.key;

              return (
                <div
                  key={cell.key}
                  className={cn(
                    "min-h-16 min-w-0 p-1.5 sm:min-h-28 sm:p-2",
                    !isLastWeek && "border-b border-border",
                    !isLastColumn && "border-r border-border",
                    isSelectedMobile && "bg-accent/60 sm:bg-transparent",
                  )}
                >
                  {/* Desktop: day number and compact event chips. */}
                  <div className="hidden sm:block">
                    <DayNumber
                      day={cell.day}
                      isToday={isToday}
                      inCurrentMonth={cell.inCurrentMonth}
                    />
                    {dayEvents.length > 0 && (
                      <ul className="mt-1.5 flex flex-col gap-1">
                        {dayEvents.map((event) => {
                          const phase = getMemberEventPhase(event, now);
                          const timeLabel = formatEventTime(event.startsAt);
                          return (
                            <li key={event.id} className="min-w-0">
                              <Link
                                href={memberEventPath(creatorSlug, event.slug)}
                                title={`${timeLabel} ${event.title}`}
                                className="interactive-press flex min-w-0 items-center gap-1.5 rounded-lg bg-background/70 px-1.5 py-1 text-xs text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
                              >
                                {phase === "live" && (
                                  <span
                                    className="size-1.5 shrink-0 rounded-full bg-member-live"
                                    aria-label="Ao vivo"
                                  />
                                )}
                                <span className="shrink-0 font-medium text-muted-foreground tabular-nums">
                                  {timeLabel}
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
                    )}
                  </div>

                  {/* Mobile: day number and compact dots per event. */}
                  {dayEvents.length > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedMobileDay((prev) => (prev === cell.key ? null : cell.key))
                      }
                      aria-label={`Ver ${dayEvents.length} ${dayEvents.length === 1 ? "evento" : "eventos"} do dia ${cell.day}`}
                      aria-expanded={isSelectedMobile}
                      className="flex size-full flex-col items-start rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:hidden"
                    >
                      <DayNumber
                        day={cell.day}
                        isToday={isToday}
                        inCurrentMonth={cell.inCurrentMonth}
                      />
                      <span className="mt-1.5 flex flex-wrap items-center gap-1 px-1">
                        {dayEvents.map((event) => {
                          const phase = getMemberEventPhase(event, now);
                          return (
                            <span
                              key={event.id}
                              className={cn(
                                "size-1.5 rounded-full",
                                phase === "live"
                                  ? "bg-member-live"
                                  : phase === "ended" || phase === "cancelled"
                                    ? "bg-muted-foreground"
                                    : "bg-primary",
                              )}
                            />
                          );
                        })}
                      </span>
                    </button>
                  ) : (
                    <div className="sm:hidden">
                      <DayNumber
                        day={cell.day}
                        isToday={isToday}
                        inCurrentMonth={cell.inCurrentMonth}
                      />
                    </div>
                  )}
                </div>
              );
            });
          })}
        </div>
      </div>

      {/* Mobile tap-to-inspect list for the selected calendar day. */}
      {selectedDayEvents.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-3 sm:hidden">
          <ul className="flex flex-col gap-1.5">
            {selectedDayEvents.map((event) => {
              const phase = getMemberEventPhase(event, now);
              return (
                <li key={event.id}>
                  <Link
                    href={memberEventPath(creatorSlug, event.slug)}
                    className="interactive-press flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30"
                  >
                    {phase === "live" && (
                      <span
                        className="size-2 shrink-0 rounded-full bg-member-live"
                        aria-label="Ao vivo"
                      />
                    )}
                    <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
                      {formatEventTime(event.startsAt)}
                    </span>
                    <span
                      className={cn(
                        "min-w-0 truncate font-medium",
                        phase === "cancelled" && "text-muted-foreground line-through",
                      )}
                    >
                      {event.title}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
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
        className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-member-live px-2 text-xs font-semibold text-white tabular-nums"
      >
        {day}
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex h-6 items-center px-1 text-xs font-medium tabular-nums sm:text-sm",
        inCurrentMonth ? "text-foreground" : "text-muted-foreground",
      )}
    >
      {day}
    </span>
  );
}
