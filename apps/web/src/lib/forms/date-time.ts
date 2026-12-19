/** Helpers for the pt-BR date and time fields (values stay `yyyy-mm-dd` and `HH:mm`). */

/** Times every `step` minutes in 24 h format; keeps `current` when it is off the grid. */
export function timeOptions(current: string, step = 15): string[] {
  const options: string[] = [];
  for (let minutes = 0; minutes < 24 * 60; minutes += step) {
    options.push(`${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`);
  }
  const time = /^(\d{2}):(\d{2})$/.exec(current);
  const validTime = time !== null && Number(time[1]) < 24 && Number(time[2]) < 60;
  if (validTime && !options.includes(current)) {
    options.push(current);
    options.sort();
  }
  return options;
}

/** `yyyy-mm-dd` of a day that exists (no 30 de fevereiro, no mês 13) → its parts. */
export function parseDayKey(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** `2027-02-19` → `19/02/2027`; empty or invalid → "". */
export function formatDateInput(value: string): string {
  const parts = parseDayKey(value);
  return parts ? `${pad(parts.day)}/${pad(parts.month)}/${parts.year}` : "";
}

/** `2027-02-19` → local Date at noon (no timezone drift); invalid → undefined. */
export function parseDateInput(value: string): Date | undefined {
  const parts = parseDayKey(value);
  return parts ? new Date(parts.year, parts.month - 1, parts.day, 12) : undefined;
}

/** Local Date → `yyyy-mm-dd`. */
export function toDateInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}
