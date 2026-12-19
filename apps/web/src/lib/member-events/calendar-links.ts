import { memberEventEndsAt } from "@vippin/core/domain/member-event";
import type { MemberEvent } from "@vippin/core/models/member-event";

/**
 * Links "Adicionar à agenda" que abrem o calendário web já preenchido
 * (Google e Outlook), sem OAuth. Como no `.ics`, o link do Meet NUNCA entra:
 * a descrição aponta para a página do evento na Vippin.
 */

export interface MemberEventCalendarInput {
  event: Pick<MemberEvent, "title" | "description" | "startsAt" | "durationMinutes">;
  areaName: string;
  /** URL absoluta da página do evento na Vippin. */
  pageUrl: string;
}

/** Descrição compartilhada pelo `.ics` e pelos links web. */
export function memberEventCalendarDescription(
  event: Pick<MemberEvent, "description">,
  pageUrl: string
): string {
  return [
    event.description?.trim(),
    `Para entrar na chamada, abra a página do evento (o link libera 15 minutos antes): ${pageUrl}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function formatUtcCompact(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function googleCalendarUrl({ event, areaName, pageUrl }: MemberEventCalendarInput): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${formatUtcCompact(event.startsAt)}/${formatUtcCompact(memberEventEndsAt(event))}`,
    details: memberEventCalendarDescription(event, pageUrl),
    location: areaName,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

export function outlookCalendarUrl({ event, areaName, pageUrl }: MemberEventCalendarInput): string {
  const params = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: event.title,
    startdt: event.startsAt.toISOString(),
    enddt: memberEventEndsAt(event).toISOString(),
    body: memberEventCalendarDescription(event, pageUrl),
    location: areaName,
  });
  return `https://outlook.live.com/calendar/0/deeplink/compose?${params}`;
}
