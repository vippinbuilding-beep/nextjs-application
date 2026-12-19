import type { CommunityPerson } from "@vippin/core/models/community";

const TIME_FORMAT = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const DAY_FORMAT = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" });
const DAY_YEAR_FORMAT = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const DATE_TIME_FORMAT = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function isSameDay(a: Date, b: Date): boolean {
  return startOfDay(a) === startOfDay(b);
}

/** Separador de dia na lista: "Hoje", "Ontem", "12 de novembro". */
export function formatDayLabel(date: Date, now: Date = new Date()): string {
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return "Hoje";
  if (diffDays === 1) return "Ontem";
  return date.getFullYear() === now.getFullYear()
    ? DAY_FORMAT.format(date)
    : DAY_YEAR_FORMAT.format(date);
}

/** Hora do post (o dia vem do separador). */
export function formatPostTime(date: Date): string {
  return TIME_FORMAT.format(date);
}

export function formatDateTime(date: Date): string {
  return DATE_TIME_FORMAT.format(date);
}

/** Texto que o autocomplete insere e que destacamos no post. */
export function mentionToken(person: Pick<CommunityPerson, "name" | "slug">): string {
  return `@${person.slug ?? person.name}`;
}

export type BodyPart =
  | { kind: "text"; value: string }
  | { kind: "link"; value: string }
  | { kind: "mention"; value: string };

const URL_PATTERN = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Quebra o corpo do post em texto, links e menções (só as menções que o
 * banco aceitou viram destaque; o resto fica como texto).
 */
export function splitPostBody(body: string, mentionTokens: string[]): BodyPart[] {
  const tokens = [...new Set(mentionTokens)].sort((a, b) => b.length - a.length);
  const mentionPattern = tokens.length
    ? new RegExp(`(${tokens.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}_-])`, "gu")
    : null;

  const parts: BodyPart[] = [];
  const pushText = (text: string) => {
    if (!text) return;
    if (!mentionPattern) {
      parts.push({ kind: "text", value: text });
      return;
    }
    let last = 0;
    for (const match of text.matchAll(mentionPattern)) {
      const index = match.index ?? 0;
      if (index > last) parts.push({ kind: "text", value: text.slice(last, index) });
      parts.push({ kind: "mention", value: match[0] });
      last = index + match[0].length;
    }
    if (last < text.length) parts.push({ kind: "text", value: text.slice(last) });
  };

  let last = 0;
  for (const match of body.matchAll(URL_PATTERN)) {
    const index = match.index ?? 0;
    pushText(body.slice(last, index));
    parts.push({ kind: "link", value: match[0] });
    last = index + match[0].length;
  }
  pushText(body.slice(last));
  return parts;
}

/** Badge de não lidas: o banco para de contar em 100. */
export function formatUnread(count: number): string {
  return count > 99 ? "99+" : String(count);
}
