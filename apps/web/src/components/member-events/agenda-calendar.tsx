"use client";

import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";

import { getMemberEventCoverUrl } from "@/components/member-events/member-event-cover";
import { memberGradientClass } from "@/lib/member-area/look";
import {
  SHORT_MONTH_LABELS,
  WEEKDAY_LABELS,
  buildMonthWeeks,
  calendarEmptyMessage,
  dayTileTiltIndex,
  formatMonthHeading,
  groupEventsByDay,
  scheduleStartForDay,
  selectMonthListEvents,
  toLocalDayKey,
} from "@/lib/member-events/calendar";
import { formatEventShortDay, formatEventTime } from "@/lib/member-events/format";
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
  /** Whether the agenda has any event at all across months (for empty-month copy). */
  agendaHasEvents: boolean;
  creatorSlug: string;
  now: Date;
  isOwner: boolean;
  cursor: CalendarCursor;
  onCursorChange: (next: CalendarCursor) => void;
  loading?: boolean;
  /** Discreet timezone note shown only when the visitor is outside Brasília time. */
  timeZoneNote?: string | null;
  onScheduleDay?: (startsAt: Date) => void;
}

interface TileTiltPair {
  front: string;
  back: string;
  backHover: string;
}

/** Literal rotation classes so Tailwind keeps every variant used for organic tile tilt. */
const TILE_TILTS: readonly TileTiltPair[] = [
  {
    front: "-rotate-3",
    back: "translate-x-1 -translate-y-1 rotate-4 scale-95",
    backHover: "mouse:group-hover/tile:translate-x-1.5 mouse:group-hover/tile:-translate-y-1.5 mouse:group-hover/tile:rotate-3",
  },
  {
    front: "rotate-3",
    back: "-translate-x-1 -translate-y-1 -rotate-4 scale-95",
    backHover: "mouse:group-hover/tile:-translate-x-1.5 mouse:group-hover/tile:-translate-y-1.5 mouse:group-hover/tile:-rotate-3",
  },
  {
    front: "-rotate-4",
    back: "translate-x-1 translate-y-1 rotate-3 scale-95",
    backHover: "mouse:group-hover/tile:translate-x-1.5 mouse:group-hover/tile:translate-y-1.5 mouse:group-hover/tile:rotate-2",
  },
  {
    front: "rotate-4",
    back: "-translate-x-1 translate-y-1 -rotate-3 scale-95",
    backHover: "mouse:group-hover/tile:-translate-x-1.5 mouse:group-hover/tile:translate-y-1.5 mouse:group-hover/tile:-rotate-2",
  },
];

const NAV_ARROW_CLASS =
  "interactive-press inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-foreground outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30 sm:size-10";

/**
 * Visual monthly calendar panel inspired by minimalist photo calendars:
 * borderless 7-column day grid on a dark rounded-3xl surface where days with
 * events display tilted cover squares (or graphite time tiles), paired with
 * a readable list of the month's upcoming events below (or beside on wide screens).
 */
export function AgendaCalendar({
  events,
  agendaHasEvents,
  creatorSlug,
  now,
  isOwner,
  cursor,
  onCursorChange,
  loading = false,
  timeZoneNote = null,
  onScheduleDay,
}: AgendaCalendarProps) {
  const [hasNavigated, setHasNavigated] = useState(false);

  const todayKey = useMemo(() => toLocalDayKey(now), [now]);
  const weeks = useMemo(
    () => buildMonthWeeks(cursor.year, cursor.month),
    [cursor.year, cursor.month],
  );
  const eventsByDay = useMemo(() => groupEventsByDay(events), [events]);
  const monthList = useMemo(
    () => selectMonthListEvents(events, cursor.year, cursor.month, now),
    [events, cursor.year, cursor.month, now],
  );

  const isCurrentMonth =
    cursor.year === now.getFullYear() && cursor.month === now.getMonth();

  function navigateTo(next: CalendarCursor) {
    if (next.year !== cursor.year || next.month !== cursor.month) {
      setHasNavigated(true);
    }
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

  const monthKey = `${cursor.year}-${cursor.month}`;
  const flatDays = useMemo(() => weeks.flat(), [weeks]);

  return (
    <div className="grid grid-cols-1 gap-8 2xl:grid-cols-[minmax(0,620px)_minmax(260px,1fr)] 2xl:items-start">
      {/* Dark rounded calendar panel */}
      <section
        aria-label={formatMonthHeading(cursor.year, cursor.month)}
        className="w-full max-w-[640px] rounded-3xl border border-white/10 bg-card/85 p-4 sm:p-8"
      >
        <div className="flex items-center justify-between gap-2">
          <MonthYearPicker
            cursor={cursor}
            now={now}
            isCurrentMonth={isCurrentMonth}
            onSelect={navigateTo}
            onJumpToday={goToToday}
          />

          <div className="flex items-center gap-1">
            {!isCurrentMonth && (
              <button
                type="button"
                onClick={goToToday}
                className="interactive-press mr-1 inline-flex h-9 cursor-pointer items-center justify-center rounded-full px-3 text-sm font-medium text-muted-foreground outline-none transition-colors duration-200 mouse:hover:bg-accent mouse:hover:text-foreground focus-visible:ring-4 focus-visible:ring-ring/30"
              >
                Hoje
              </button>
            )}
            <button
              type="button"
              onClick={goToPreviousMonth}
              aria-label="Mês anterior"
              className={NAV_ARROW_CLASS}
            >
              <ChevronLeft className="size-5 stroke-[1.75] sm:size-6" aria-hidden />
            </button>
            <button
              type="button"
              onClick={goToNextMonth}
              aria-label="Próximo mês"
              className={NAV_ARROW_CLASS}
            >
              <ChevronRight className="size-5 stroke-[1.75] sm:size-6" aria-hidden />
            </button>
          </div>
        </div>

        {/* Weekday headers: gray, 13-15px, sentence case */}
        <div className="mt-5 mb-2.5 grid grid-cols-7 gap-x-1.5 sm:mt-7 sm:mb-4 sm:gap-x-3">
          {WEEKDAY_LABELS.map((label) => (
            <div
              key={label}
              className="text-center text-[13px] font-normal text-muted-foreground sm:text-[15px]"
            >
              {label}
            </div>
          ))}
        </div>

        {/* Loose 7-column day grid with no lines or cell borders */}
        <div
          key={monthKey}
          aria-busy={loading || undefined}
          className={cn(
            "grid grid-cols-7 gap-x-1.5 gap-y-2 transition-opacity duration-250 sm:gap-x-3 sm:gap-y-4",
            hasNavigated && "animate-in fade-in-0 duration-200",
            loading && "opacity-50",
          )}
        >
          {flatDays.map((cell) => {
            const isToday = cell.key === todayKey;
            const isPast = cell.inCurrentMonth && cell.key < todayKey;
            const canSchedule =
              isOwner &&
              Boolean(onScheduleDay) &&
              scheduleStartForDay(cell.key, now) !== null;
            const dayEvents = eventsByDay.get(cell.key) ?? [];

            if (dayEvents.length === 1) {
              const event = dayEvents[0]!;
              const tilt = TILE_TILTS[dayTileTiltIndex(cell.key, TILE_TILTS.length)]!;
              const timeLabel = formatEventTime(event.startsAt);

              return (
                <div
                  key={cell.key}
                  className="relative flex aspect-square items-center justify-center"
                >
                  <Link
                    href={memberEventPath(creatorSlug, event.slug)}
                    title={`${timeLabel} — ${event.title}`}
                    aria-label={`Dia ${cell.day}: ${event.title}, às ${timeLabel}`}
                    className="group/tile interactive-press relative block size-full cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/50 mouse:hover:z-10 sm:rounded-2xl"
                  >
                    <EventTileSurface
                      event={event}
                      now={now}
                      tiltClass={tilt.front}
                      outsideMonth={!cell.inCurrentMonth}
                    />
                  </Link>
                  {isToday && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute -bottom-1.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-foreground"
                    />
                  )}
                </div>
              );
            }

            if (dayEvents.length > 1) {
              const frontEvent = dayEvents[0]!;
              const backEvent = dayEvents[1]!;
              const tilt = TILE_TILTS[dayTileTiltIndex(cell.key, TILE_TILTS.length)]!;

              return (
                <div
                  key={cell.key}
                  className="relative flex aspect-square items-center justify-center"
                >
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-label={`Dia ${cell.day}: ${dayEvents.length} eventos`}
                        className="group/tile interactive-press relative block size-full cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/50 mouse:hover:z-10 sm:rounded-2xl"
                      >
                        {/* Stacked second cover behind */}
                        <span
                          aria-hidden
                          className={cn(
                            "pointer-events-none absolute inset-0 overflow-hidden rounded-xl opacity-80 shadow-md shadow-black/50 transition-transform duration-300 ease-spring-soft sm:rounded-2xl",
                            memberGradientClass(backEvent.id),
                            tilt.back,
                            tilt.backHover,
                            !cell.inCurrentMonth && "opacity-35",
                          )}
                        >
                          {backEvent.coverPath && (
                            <Image
                              src={getMemberEventCoverUrl(backEvent.id, backEvent.coverPath)}
                              alt=""
                              fill
                              sizes="(min-width: 640px) 84px, 48px"
                              unoptimized
                              className="object-cover"
                            />
                          )}
                        </span>

                        {/* Front cover */}
                        <EventTileSurface
                          event={frontEvent}
                          now={now}
                          tiltClass={tilt.front}
                          outsideMonth={!cell.inCurrentMonth}
                        />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="center" className="w-72 rounded-2xl p-2.5">
                      <p className="px-2 pb-1.5 text-[13px] font-medium text-muted-foreground">
                        {formatEventShortDay(frontEvent.startsAt)}
                      </p>
                      <ul className="flex flex-col gap-1">
                        {dayEvents.map((event) => (
                          <li key={event.id}>
                            <DayPopoverEventItem
                              event={event}
                              creatorSlug={creatorSlug}
                              now={now}
                            />
                          </li>
                        ))}
                      </ul>
                      {canSchedule && (
                        <button
                          type="button"
                          onClick={() => scheduleForDayKey(cell.key)}
                          className="interactive-press mt-2 flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-border bg-background/60 px-3 text-sm font-medium text-foreground outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30"
                        >
                          <Plus className="size-4" aria-hidden />
                          Agendar neste dia
                        </button>
                      )}
                    </PopoverContent>
                  </Popover>
                  {isToday && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute -bottom-1.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-foreground"
                    />
                  )}
                </div>
              );
            }

            // Empty day cell
            if (canSchedule) {
              return (
                <div
                  key={cell.key}
                  className="relative flex aspect-square items-center justify-center"
                >
                  <button
                    type="button"
                    onClick={() => scheduleForDayKey(cell.key)}
                    aria-label={`Agendar evento no dia ${cell.day}`}
                    className="group/day interactive-press relative flex size-full cursor-pointer items-center justify-center rounded-xl outline-none transition-colors duration-200 mouse:hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-ring/40 sm:rounded-2xl"
                  >
                    <DayNumber
                      day={cell.day}
                      isToday={isToday}
                      isPast={isPast}
                      inCurrentMonth={cell.inCurrentMonth}
                    />
                    <Plus
                      className="pointer-events-none absolute top-1 right-1 size-3 text-muted-foreground opacity-0 transition-opacity duration-200 mouse:group-hover/day:opacity-100 sm:top-1.5 sm:right-1.5 sm:size-3.5"
                      aria-hidden
                    />
                  </button>
                </div>
              );
            }

            return (
              <div
                key={cell.key}
                className="relative flex aspect-square items-center justify-center"
              >
                <DayNumber
                  day={cell.day}
                  isToday={isToday}
                  isPast={isPast}
                  inCurrentMonth={cell.inCurrentMonth}
                />
              </div>
            );
          })}
        </div>

        {timeZoneNote && (
          <p className="mt-5 text-[13px] text-muted-foreground">{timeZoneNote}</p>
        )}
      </section>

      {/* Upcoming events list for the displayed month so viewers don't rely solely on covers */}
      <aside aria-label="Eventos do mês" className="flex w-full max-w-[640px] flex-col gap-3 2xl:max-w-none">
        {monthList.kind === "empty" ? (
          !loading && (
            <p className="text-base text-muted-foreground">
              {calendarEmptyMessage(isOwner, agendaHasEvents)}
            </p>
          )
        ) : (
          <>
            <h3 className="text-base font-semibold text-foreground">
              {monthList.kind === "upcoming" ? "Próximos do mês" : "Eventos do mês"}
            </h3>
            <ul className="flex flex-col gap-1">
              {monthList.events.map((event) => (
                <li key={event.id}>
                  <MonthEventRow
                    event={event}
                    creatorSlug={creatorSlug}
                    now={now}
                    muted={monthList.kind === "past"}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
    </div>
  );
}

function MonthYearPicker({
  cursor,
  now,
  isCurrentMonth,
  onSelect,
  onJumpToday,
}: {
  cursor: CalendarCursor;
  now: Date;
  isCurrentMonth: boolean;
  onSelect: (next: CalendarCursor) => void;
  onJumpToday: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(cursor.year);

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) setPickerYear(cursor.year);
    setOpen(nextOpen);
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="group interactive-press -ml-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2 py-1 text-left outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30"
        >
          <h2 className="text-lg font-semibold tracking-[-0.02em] text-foreground sm:text-2xl">
            {formatMonthHeading(cursor.year, cursor.month)}
          </h2>
          <ChevronRight
            className="size-4 shrink-0 text-foreground/75 transition-transform duration-200 group-data-[state=open]:rotate-90 sm:size-5"
            aria-hidden
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 rounded-2xl p-3">
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setPickerYear((y) => y - 1)}
            aria-label="Ano anterior"
            className="interactive-press inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-foreground outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <span className="text-sm font-semibold text-foreground tabular-nums">
            {pickerYear}
          </span>
          <button
            type="button"
            onClick={() => setPickerYear((y) => y + 1)}
            aria-label="Próximo ano"
            className="interactive-press inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-foreground outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {SHORT_MONTH_LABELS.map((label, monthIndex) => {
            const isSelected = pickerYear === cursor.year && monthIndex === cursor.month;
            const isThisMonth =
              pickerYear === now.getFullYear() && monthIndex === now.getMonth();
            return (
              <button
                key={label}
                type="button"
                onClick={() => {
                  onSelect({ year: pickerYear, month: monthIndex });
                  setOpen(false);
                }}
                className={cn(
                  "interactive-press h-9 cursor-pointer rounded-xl text-sm font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/40",
                  isSelected
                    ? "bg-secondary text-secondary-foreground"
                    : isThisMonth
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground mouse:hover:bg-accent mouse:hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>

        {!isCurrentMonth && (
          <button
            type="button"
            onClick={() => {
              onJumpToday();
              setOpen(false);
            }}
            className="interactive-press mt-2.5 flex h-9 w-full cursor-pointer items-center justify-center rounded-full border border-border text-sm font-medium text-foreground outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            Ir para hoje
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function EventTileSurface({
  event,
  now,
  tiltClass,
  outsideMonth,
}: {
  event: MemberEvent;
  now: Date;
  tiltClass: string;
  outsideMonth: boolean;
}) {
  const phase = getMemberEventPhase(event, now);
  const timeLabel = formatEventTime(event.startsAt);
  const coverUrl = event.coverPath
    ? getMemberEventCoverUrl(event.id, event.coverPath)
    : null;
  const mutedPhase = phase === "ended" || phase === "cancelled";

  return (
    <span
      className={cn(
        "relative flex size-full items-center justify-center overflow-hidden rounded-xl shadow-lg shadow-black/55 transition-[transform,opacity] duration-300 ease-spring-soft mouse:group-hover/tile:rotate-0 mouse:group-hover/tile:scale-105 sm:rounded-2xl",
        memberGradientClass(event.id),
        tiltClass,
        outsideMonth && "opacity-45 mouse:group-hover/tile:opacity-100",
        !outsideMonth && mutedPhase && "opacity-65 mouse:group-hover/tile:opacity-100",
      )}
    >
      {coverUrl ? (
        <Image
          src={coverUrl}
          alt=""
          fill
          sizes="(min-width: 640px) 84px, 48px"
          unoptimized
          className="object-cover"
        />
      ) : (
        <span
          className={cn(
            "px-1 text-[11px] font-medium text-white tabular-nums sm:text-sm",
            phase === "cancelled" && "text-white/60 line-through",
          )}
        >
          {timeLabel}
        </span>
      )}

      {phase === "live" && (
        <span
          aria-hidden
          className="absolute top-1.5 right-1.5 size-2 rounded-full bg-member-live ring-2 ring-background"
        />
      )}
    </span>
  );
}

function DayPopoverEventItem({
  event,
  creatorSlug,
  now,
}: {
  event: MemberEvent;
  creatorSlug: string;
  now: Date;
}) {
  const phase = getMemberEventPhase(event, now);
  const timeLabel = formatEventTime(event.startsAt);
  const coverUrl = event.coverPath
    ? getMemberEventCoverUrl(event.id, event.coverPath)
    : null;

  return (
    <Link
      href={memberEventPath(creatorSlug, event.slug)}
      className="interactive-press flex items-center gap-2.5 rounded-xl p-2 outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <span
        className={cn(
          "relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg",
          memberGradientClass(event.id),
        )}
      >
        {coverUrl ? (
          <Image
            src={coverUrl}
            alt=""
            fill
            sizes="40px"
            unoptimized
            className="object-cover"
          />
        ) : (
          <span className="text-[11px] font-medium text-white tabular-nums">
            {timeLabel}
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={cn(
            "line-clamp-2 text-sm font-medium leading-snug text-foreground break-words",
            phase === "cancelled" && "text-muted-foreground line-through",
            phase === "ended" && "text-muted-foreground",
          )}
        >
          {event.title}
        </span>
        <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground tabular-nums">
          {phase === "live" && (
            <span className="size-1.5 shrink-0 rounded-full bg-member-live" aria-hidden />
          )}
          <span>{phase === "live" ? `Ao vivo, ${timeLabel}` : timeLabel}</span>
        </span>
      </span>
    </Link>
  );
}

function MonthEventRow({
  event,
  creatorSlug,
  now,
  muted = false,
}: {
  event: MemberEvent;
  creatorSlug: string;
  now: Date;
  muted?: boolean;
}) {
  const phase = getMemberEventPhase(event, now);
  const timeLabel = formatEventTime(event.startsAt);
  const coverUrl = event.coverPath
    ? getMemberEventCoverUrl(event.id, event.coverPath)
    : null;

  return (
    <Link
      href={memberEventPath(creatorSlug, event.slug)}
      className="interactive-press group -mx-2.5 flex items-center gap-3.5 rounded-2xl p-2.5 outline-none transition-colors duration-200 mouse:hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30"
    >
      <span
        className={cn(
          "relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl sm:size-14",
          memberGradientClass(event.id),
          (muted || phase === "ended" || phase === "cancelled") && "opacity-75",
        )}
      >
        {coverUrl ? (
          <Image
            src={coverUrl}
            alt=""
            fill
            sizes="56px"
            unoptimized
            className="object-cover"
          />
        ) : (
          <span className="text-xs font-medium text-white tabular-nums">
            {timeLabel}
          </span>
        )}
      </span>

      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={cn(
            "line-clamp-2 text-[15px] font-medium leading-snug text-foreground break-words",
            phase === "cancelled" && "text-muted-foreground line-through",
            phase === "ended" && "text-muted-foreground",
          )}
        >
          {event.title}
        </span>
        <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          {phase === "live" && (
            <span
              className="size-1.5 shrink-0 rounded-full bg-member-live"
              aria-label="Ao vivo"
            />
          )}
          <time dateTime={event.startsAt.toISOString()}>
            {formatEventShortDay(event.startsAt)} às {timeLabel}
          </time>
        </span>
      </span>
    </Link>
  );
}

function DayNumber({
  day,
  isToday,
  isPast,
  inCurrentMonth,
}: {
  day: number;
  isToday: boolean;
  isPast: boolean;
  inCurrentMonth: boolean;
}) {
  if (isToday) {
    return (
      <span
        aria-current="date"
        className="inline-flex size-9 items-center justify-center rounded-full bg-foreground text-base font-medium text-background tabular-nums sm:size-12 sm:text-2xl"
      >
        {day}
      </span>
    );
  }

  return (
    <span
      className={cn(
        "text-lg font-normal leading-none tabular-nums sm:text-2xl md:text-[28px]",
        !inCurrentMonth
          ? "text-muted-foreground/30"
          : isPast
            ? "text-foreground/45"
            : "text-foreground",
      )}
    >
      {day}
    </span>
  );
}
