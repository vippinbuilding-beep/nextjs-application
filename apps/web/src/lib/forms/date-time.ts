/** Helpers for the pt-BR date and time fields (values stay `yyyy-mm-dd` and `HH:mm`). */

/** Times every `step` minutes in 24 h format; keeps `current` when it is off the grid. */
export function timeOptions(current: string, step = 15): string[] {
  const options: string[] = [];
  for (let minutes = 0; minutes < 24 * 60; minutes += step) {
    options.push(`${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`);
  }
  if (/^\d{2}:\d{2}$/.test(current) && !options.includes(current)) {
    options.push(current);
    options.sort();
  }
  return options;
}

/** `2027-02-19` → `19/02/2027`; empty or invalid → "". */
export function formatDateInput(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

/** `2027-02-19` → local Date at noon (no timezone drift); invalid → undefined. */
export function parseDateInput(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) : undefined;
}

/** Local Date → `yyyy-mm-dd`. */
export function toDateInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}
