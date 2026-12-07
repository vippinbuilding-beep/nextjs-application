import { memberEventEndsAt } from "@vippin/core/domain/member-event";
import type { MemberEvent } from "@vippin/core/models/member-event";

/**
 * Arquivo `.ics` (RFC 5545) de um evento, sem dependência. Horários em UTC
 * (`...Z`), então não precisa de VTIMEZONE. O link do Meet NUNCA entra: a
 * descrição aponta para a página do evento na Vippin, onde o botão libera o
 * link na hora certa para quem tem acesso.
 */

function formatUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

/** Quebra em linhas de até 75 bytes, continuação com um espaço. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;

  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (currentBytes + bytes > limit) {
      parts.push(current);
      current = "";
      currentBytes = 0;
    }
    current += char;
    currentBytes += bytes;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export interface MemberEventIcsInput {
  event: MemberEvent;
  areaName: string;
  /** URL absoluta da página do evento na Vippin. */
  pageUrl: string;
  now?: Date;
}

export function buildMemberEventIcs({
  event,
  areaName,
  pageUrl,
  now = new Date(),
}: MemberEventIcsInput): string {
  const description = [
    event.description?.trim(),
    `Para entrar na chamada, abra a página do evento (o link libera 15 minutos antes): ${pageUrl}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Vippin//Area de membros//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.id}@vippin`,
    `DTSTAMP:${formatUtc(now)}`,
    // Muda sempre que o evento é editado: o calendário troca a cópia antiga.
    `SEQUENCE:${Math.floor(event.updatedAt.getTime() / 1000)}`,
    `DTSTART:${formatUtc(event.startsAt)}`,
    `DTEND:${formatUtc(memberEventEndsAt(event))}`,
    `SUMMARY:${escapeText(event.title)}`,
    `DESCRIPTION:${escapeText(description)}`,
    `LOCATION:${escapeText(areaName)}`,
    `URL:${pageUrl}`,
    `STATUS:${event.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeText(event.title)}`,
    "TRIGGER:-PT15M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return `${lines.map(fold).join("\r\n")}\r\n`;
}
