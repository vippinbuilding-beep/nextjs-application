/**
 * Datas dos eventos na tela. Rodam no cliente, então usam o fuso de quem
 * está vendo (o membro pode estar fora do Brasil). O criador agenda no
 * horário de Brasília (ver `fromBrasiliaInput`).
 */

const DAY_FORMAT = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
});

const SHORT_DAY_OPTIONS: Intl.DateTimeFormatOptions = {
  weekday: "short",
  day: "numeric",
  month: "short",
};
const SHORT_DAY_FORMAT = new Intl.DateTimeFormat("pt-BR", SHORT_DAY_OPTIONS);

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: "2-digit",
  minute: "2-digit",
};
const TIME_FORMAT = new Intl.DateTimeFormat("pt-BR", TIME_OPTIONS);

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "Quinta-feira, 10 de dezembro" */
export function formatEventDay(date: Date): string {
  return capitalize(DAY_FORMAT.format(date));
}

/**
 * Formatadores num fuso fixo, para o servidor (que roda em UTC): a página
 * pública mostra o horário de Brasília, como o resto do app no servidor.
 */
const zonedFormats = new Map<string, Intl.DateTimeFormat>();
function zonedFormat(options: Intl.DateTimeFormatOptions, key: string, timeZone: string): Intl.DateTimeFormat {
  const cacheKey = `${key}:${timeZone}`;
  let format = zonedFormats.get(cacheKey);
  if (!format) {
    format = new Intl.DateTimeFormat("pt-BR", { ...options, timeZone });
    zonedFormats.set(cacheKey, format);
  }
  return format;
}

/** "Qui., 10 de dez." (no fuso de quem vê, ou em `timeZone`) */
export function formatEventShortDay(date: Date, timeZone?: string): string {
  const format = timeZone ? zonedFormat(SHORT_DAY_OPTIONS, "short-day", timeZone) : SHORT_DAY_FORMAT;
  return capitalize(format.format(date));
}

/** "19:00" (no fuso de quem vê, ou em `timeZone`) */
export function formatEventTime(date: Date, timeZone?: string): string {
  const format = timeZone ? zonedFormat(TIME_OPTIONS, "time", timeZone) : TIME_FORMAT;
  return format.format(date);
}

/** "19:00 até 20:30" */
export function formatEventTimeRange(start: Date, end: Date): string {
  return `${formatEventTime(start)} até ${formatEventTime(end)}`;
}

/**
 * Relative day + time in the viewer's timezone:
 * "Hoje às 19:00", "Amanhã às 19:00", or "Ter., 22 de dez. às 19:00".
 */
export function formatEventRelativeDateTime(date: Date, now: Date): string {
  const time = formatEventTime(date);
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const startOfNow = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diffDays = Math.round((startOfDate - startOfNow) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return `Hoje às ${time}`;
  if (diffDays === 1) return `Amanhã às ${time}`;
  return `${formatEventShortDay(date)} às ${time}`;
}

/** "1 h 30 min", "45 min", "2 h" */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** Nome do fuso de quem vê, quando não é o de Brasília (ex.: "horário de Lisboa"). */
export function viewerTimeZoneNote(): string | null {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!zone || zone === "America/Sao_Paulo") return null;
  // Brasil inteiro em UTC-3 (sem horário de verão): mesmo horário de Brasília.
  const offset = -new Date().getTimezoneOffset();
  if (offset === -180) return null;
  const city = zone.split("/").pop()?.replace(/_/g, " ");
  return city ? `No seu fuso (${city})` : "No seu fuso";
}

/**
 * Contagem até o início: "em 3 dias", "em 5 h 20 min", "em 12 min",
 * "em 40 s".
 */
export function formatCountdown(target: Date, now: Date): string {
  const seconds = Math.max(0, Math.round((target.getTime() - now.getTime()) / 1000));
  if (seconds < 60) return `em ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `em ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    const rest = minutes % 60;
    return rest === 0 ? `em ${hours} h` : `em ${hours} h ${rest} min`;
  }
  return `em ${Math.floor(hours / 24)} dias`;
}
