import { getMemberEventPhase } from "@vippin/core/domain/member-event";
import type { MemberEvent } from "@vippin/core/models/member-event";
import { parseDayKey } from "@/lib/forms/date-time";

/**
 * Pure calendar utilities for the member area agenda view.
 * All calendar grids start on Monday ("Seg") and group events by local day.
 */

export const WEEKDAY_LABELS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"] as const;

export const SHORT_MONTH_LABELS = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
] as const;

export interface CalendarDay {
  /** Local day key in YYYY-MM-DD format. */
  key: string;
  /** Four-digit year of this cell. */
  year: number;
  /** Zero-indexed month (0 = January, 11 = December). */
  month: number;
  /** Day of month (1-31). */
  day: number;
  /** Whether this cell belongs to the displayed month. */
  inCurrentMonth: boolean;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatDayKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

const dayKeyFormats = new Map<string, Intl.DateTimeFormat>();

function getDayKeyFormat(timeZone: string): Intl.DateTimeFormat {
  let formatter = dayKeyFormats.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dayKeyFormats.set(timeZone, formatter);
  }
  return formatter;
}

/**
 * Returns the YYYY-MM-DD key for `date` in the viewer's local timezone
 * (or in `timeZone` when explicitly provided).
 */
export function toLocalDayKey(date: Date, timeZone?: string): string {
  if (!timeZone) {
    return formatDayKey(date.getFullYear(), date.getMonth(), date.getDate());
  }

  const parts = getDayKeyFormat(timeZone).formatToParts(date);
  let year = "";
  let month = "";
  let day = "";
  for (const part of parts) {
    if (part.type === "year") year = part.value;
    else if (part.type === "month") month = part.value;
    else if (part.type === "day") day = part.value;
  }
  return `${year}-${month}-${day}`;
}

/**
 * Builds the Monday-first weeks covering the given month (`month` is 0-indexed).
 * Returns 4, 5, or 6 weeks of 7 days each, padded with adjacent month days.
 */
export function buildMonthWeeks(year: number, month: number): CalendarDay[][] {
  const firstOfMonth = new Date(Date.UTC(year, month, 1));
  const lastOfMonth = new Date(Date.UTC(year, month + 1, 0));

  // Convert JS weekday (0 = Sun .. 6 = Sat) to Monday-first offset (0 = Mon .. 6 = Sun).
  const leadingDays = (firstOfMonth.getUTCDay() + 6) % 7;
  const daysInMonth = lastOfMonth.getUTCDate();
  const trailingDays = (7 - ((leadingDays + daysInMonth) % 7)) % 7;
  const totalCells = leadingDays + daysInMonth + trailingDays;

  const weeks: CalendarDay[][] = [];
  for (let offset = 0; offset < totalCells; offset += 7) {
    const week: CalendarDay[] = [];
    for (let col = 0; col < 7; col++) {
      const cellDate = new Date(Date.UTC(year, month, 1 - leadingDays + offset + col));
      const cellYear = cellDate.getUTCFullYear();
      const cellMonth = cellDate.getUTCMonth();
      const cellDay = cellDate.getUTCDate();
      week.push({
        key: formatDayKey(cellYear, cellMonth, cellDay),
        year: cellYear,
        month: cellMonth,
        day: cellDay,
        inCurrentMonth: cellYear === year && cellMonth === month,
      });
    }
    weeks.push(week);
  }

  return weeks;
}

/**
 * Groups events by their local YYYY-MM-DD day key, sorting events within each day
 * chronologically by `startsAt`.
 */
export function groupEventsByDay<T extends { startsAt: Date }>(
  events: readonly T[],
  timeZone?: string,
): Map<string, T[]> {
  const grouped = new Map<string, T[]>();

  for (const event of events) {
    const key = toLocalDayKey(event.startsAt, timeZone);
    const bucket = grouped.get(key);
    if (bucket) {
      bucket.push(event);
    } else {
      grouped.set(key, [event]);
    }
  }

  for (const bucket of grouped.values()) {
    bucket.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  }

  return grouped;
}

/**
 * Merges upcoming and past event lists, deduplicating by `id` and sorting
 * chronologically by `startsAt`.
 */
export function mergeAgendaEvents<T extends { id: string; startsAt: Date }>(
  upcoming: readonly T[],
  past: readonly T[],
): T[] {
  const byId = new Map<string, T>();
  for (const event of past) {
    byId.set(event.id, event);
  }
  for (const event of upcoming) {
    byId.set(event.id, event);
  }
  return Array.from(byId.values()).sort(
    (a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
  );
}

const MONTH_HEADING_FORMAT = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** Formats month and year in pt-BR with capitalized month (e.g. "Dezembro de 2026"). */
export function formatMonthHeading(year: number, month: number): string {
  const formatted = MONTH_HEADING_FORMAT.format(new Date(Date.UTC(year, month, 1)));
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

const PORTUGUESE_CITY_NAMES: Record<string, string> = {
  "Sao Paulo": "São Paulo",
  Belem: "Belém",
  Cuiaba: "Cuiabá",
  Maceio: "Maceió",
  Santarem: "Santarém",
  Lisbon: "Lisboa",
  "New York": "Nova York",
  London: "Londres",
};

const clockFormats = new Map<string, Intl.DateTimeFormat>();

function getClockFormat(timeZone?: string): Intl.DateTimeFormat {
  const key = timeZone ?? "__local__";
  let formatter = clockFormats.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
      ...(timeZone ? { timeZone } : {}),
    });
    clockFormats.set(key, formatter);
  }
  return formatter;
}

function formatTimeZoneLabel(timeZone: string | undefined): string | null {
  if (!timeZone) return null;
  if (timeZone === "UTC" || timeZone === "Etc/UTC") return "UTC";
  const rawCity = timeZone.split("/").pop()?.replace(/_/g, " ");
  if (!rawCity) return null;
  const city = PORTUGUESE_CITY_NAMES[rawCity] ?? rawCity;
  return `horário de ${city}`;
}

/**
 * Formats the current local clock and timezone note for the calendar header
 * (e.g. "18:54, horário de São Paulo").
 */
export function formatCalendarClock(now: Date, timeZone?: string): string {
  const resolvedZone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const time = getClockFormat(timeZone).format(now);
  const zoneLabel = formatTimeZoneLabel(resolvedZone);
  return zoneLabel ? `${time}, ${zoneLabel}` : time;
}

/**
 * Text under an empty month in the calendar. "Nenhum evento marcado" is only
 * true when the agenda has no event at all; otherwise just this month is empty.
 */
export function calendarEmptyMessage(isOwner: boolean, agendaHasEvents: boolean): string {
  if (agendaHasEvents) return "Nenhum evento neste mês.";
  return isOwner
    ? "Nenhum evento marcado. Agende o primeiro e seus membros recebem um aviso."
    : "Nenhum evento marcado por enquanto. Você recebe um aviso quando sair o próximo.";
}

/** Hour suggested when the creator clicks a day in the calendar. */
export const CALENDAR_DEFAULT_HOUR = 19;

/**
 * Least time between now and a suggested start: `now` may be up to 30 s old
 * (useNow) and filling the form takes a while, and the form refuses a start
 * in the past.
 */
export const SCHEDULE_MIN_LEAD_MS = 15 * 60_000;

/**
 * Start suggested for an event on `dayKey` (YYYY-MM-DD in the viewer's local
 * timezone, the same as the grid): 19:00 of that day, in the same timezone,
 * so the event lands on the clicked cell. When that is less than 15 min away
 * it is the first full hour at least 15 min ahead, on the same day; with none
 * left (or a past day) it is null.
 */
export function scheduleStartForDay(dayKey: string, now: Date): Date | null {
  const parts = parseDayKey(dayKey);
  if (!parts) return null;
  const [year, month, day] = [parts.year, parts.month - 1, parts.day];
  const earliest = now.getTime() + SCHEDULE_MIN_LEAD_MS;
  const suggested = new Date(year, month, day, CALENDAR_DEFAULT_HOUR, 0, 0, 0);
  if (suggested.getTime() >= earliest) return suggested;
  const nextHour = new Date(earliest);
  if (nextHour.getMinutes() || nextHour.getSeconds() || nextHour.getMilliseconds()) {
    nextHour.setMinutes(0, 0, 0);
    nextHour.setHours(nextHour.getHours() + 1);
  }
  return toLocalDayKey(nextHour) === dayKey ? nextHour : null;
}

/**
 * Events that start inside the given month (`month` is 0-indexed), in the
 * viewer's local timezone like the grid. The grid also shows days of the
 * months around it; "empty month" must look only at the month itself.
 */
export function eventsInMonth<T extends { startsAt: Date }>(
  events: readonly T[],
  year: number,
  month: number
): T[] {
  return events.filter(
    (event) => event.startsAt.getFullYear() === year && event.startsAt.getMonth() === month
  );
}

/**
 * Deterministic index for subtle card tilt in the calendar grid so each day's
 * event tile keeps the same organic angle across renders.
 */
export function dayTileTiltIndex(seed: string, variantCount: number): number {
  if (variantCount <= 0) return 0;
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash % variantCount;
}

export type MonthListSelection<T> =
  | { kind: "upcoming"; events: T[] }
  | { kind: "past"; events: T[] }
  | { kind: "empty"; events: [] };

/**
 * Selects the events listed alongside/below the monthly calendar so viewers
 * never rely solely on cover thumbnails. Prefers active upcoming/live events
 * in the displayed month, falling back to that month's past/cancelled events
 * when none remain upcoming.
 */
export function selectMonthListEvents<
  T extends Pick<MemberEvent, "startsAt" | "durationMinutes" | "status">,
>(events: readonly T[], year: number, month: number, now: Date): MonthListSelection<T> {
  const inMonth = eventsInMonth(events, year, month).sort(
    (a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
  );
  if (inMonth.length === 0) {
    return { kind: "empty", events: [] };
  }

  const upcoming = inMonth.filter((event) => {
    const phase = getMemberEventPhase(event, now);
    return phase === "live" || phase === "open" || phase === "upcoming";
  });

  if (upcoming.length > 0) {
    return { kind: "upcoming", events: upcoming };
  }

  return { kind: "past", events: inMonth };
}
