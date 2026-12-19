import { toBrasiliaInput } from "@vippin/core/domain/member-event";

const DAY_MS = 24 * 60 * 60 * 1000;
const BRASILIA_OFFSET_MS = -3 * 60 * 60 * 1000;

export interface DateShortcut {
  id: "today" | "tomorrow" | "weekend";
  label: string;
  /** Date string in `yyyy-mm-dd` (Brasília time). */
  value: string;
}

/**
 * Quick date shortcuts in Brasília time for scheduling events:
 * "Hoje", "Amanhã", and "Sábado" (or "Domingo" when tomorrow is already Saturday,
 * so the three quick choices never point to the same day).
 */
export function buildEventDateShortcuts(now: Date): DateShortcut[] {
  const today = toBrasiliaInput(now).date;
  const tomorrow = toBrasiliaInput(new Date(now.getTime() + DAY_MS)).date;

  // Weekday in Brasília (0 = Sunday ... 6 = Saturday).
  const brasiliaWeekday = new Date(now.getTime() + BRASILIA_OFFSET_MS).getUTCDay();
  const daysToSaturday = (6 - brasiliaWeekday + 7) % 7;

  let weekendDays: number;
  let weekendLabel: string;
  if (daysToSaturday === 0) {
    // Today is Saturday: jump to next Saturday.
    weekendDays = 7;
    weekendLabel = "Sábado";
  } else if (daysToSaturday === 1) {
    // Tomorrow is already Saturday: offer Sunday to avoid duplicate dates.
    weekendDays = 2;
    weekendLabel = "Domingo";
  } else {
    weekendDays = daysToSaturday;
    weekendLabel = "Sábado";
  }

  const weekend = toBrasiliaInput(new Date(now.getTime() + weekendDays * DAY_MS)).date;

  return [
    { id: "today", label: "Hoje", value: today },
    { id: "tomorrow", label: "Amanhã", value: tomorrow },
    { id: "weekend", label: weekendLabel, value: weekend },
  ];
}

/** Compact duration label for segmented pills ("30 min", "1 h", "1 h 30", "2 h"). */
export function formatCompactDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest}`;
}

/** Scrolls smoothly to an invalid field (respecting reduced motion) and focuses it. */
export function focusInvalidField(element: HTMLElement | null) {
  if (!element) return;
  const reduceMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({
    behavior: reduceMotion ? "auto" : "smooth",
    block: "center",
  });
  element.focus({ preventScroll: true });
}
