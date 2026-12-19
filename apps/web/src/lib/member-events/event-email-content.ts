import { createHash } from "node:crypto";

import { memberAgendaPath, memberEventEndsAt, memberEventPath } from "@vippin/core/domain/member-event";
import type { EmailContent } from "@/lib/email/layout";
import { googleCalendarUrl, outlookCalendarUrl } from "@/lib/member-events/calendar-links";
import type { PlanEvent, PlannedEmail } from "@/lib/member-events/event-email-plan";
import { formatDuration } from "@/lib/member-events/format";

/**
 * Texto dos e-mails da agenda (puro, sem banco). Horários no fuso de Brasília,
 * como os avisos in-app; o link do Meet nunca vai no e-mail, só a página do
 * evento (o botão libera o link 15 min antes para quem tem acesso).
 */

const TIME_ZONE = "America/Sao_Paulo";
const DESCRIPTION_MAX = 280;

const DAY = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, weekday: "long", day: "numeric", month: "long" });
const TIME = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });

/** "Quinta-feira, 24 de dezembro, às 19:00" */
export function formatEmailWhen(date: Date): string {
  const day = DAY.format(date);
  return `${day.charAt(0).toUpperCase()}${day.slice(1)}, às ${TIME.format(date)}`;
}

export interface EventEmailContext {
  /** Origem do site (NEXT_PUBLIC_SITE_URL), sem barra no fim. */
  siteUrl: string;
  areaName: string;
  creatorSlug: string | null;
  events: Map<string, PlanEvent>;
  /** Link "parar de receber" (null = sem segredo configurado). */
  unsubscribeUrl: string | null;
}

function eventUrl(ctx: EventEmailContext, event: PlanEvent): string {
  const path = ctx.creatorSlug ? memberEventPath(ctx.creatorSlug, event.slug) : "/my-memberships";
  return `${ctx.siteUrl}${path}`;
}

function agendaUrl(ctx: EventEmailContext): string {
  return `${ctx.siteUrl}${ctx.creatorSlug ? memberAgendaPath(ctx.creatorSlug) : "/my-memberships"}`;
}

function excerpt(text: string | undefined): string | undefined {
  const clean = text?.trim().replace(/\s+/g, " ");
  if (!clean) return undefined;
  return clean.length > DESCRIPTION_MAX ? `${clean.slice(0, DESCRIPTION_MAX - 1).trimEnd()}…` : clean;
}

function calendarLinks(ctx: EventEmailContext, event: PlanEvent): EmailContent["links"] {
  const input = { event, areaName: ctx.areaName, pageUrl: eventUrl(ctx, event) };
  return {
    label: "Adicionar à sua agenda",
    items: [
      { label: "Google Agenda", url: googleCalendarUrl(input) },
      { label: "Outlook", url: outlookCalendarUrl(input) },
      { label: "Apple e outros", url: `${ctx.siteUrl}/api/member-events/${event.id}/ics` },
    ],
  };
}

function footer(ctx: EventEmailContext): EmailContent["footer"] {
  return {
    text: `Você recebeu este e-mail porque é membro de ${ctx.areaName} no Vippin.`,
    link: ctx.unsubscribeUrl
      ? { label: "Parar de receber e-mails da agenda desta área", url: ctx.unsubscribeUrl }
      : undefined,
  };
}

function whenLine(event: PlanEvent): string {
  return `${formatEmailWhen(event.startsAt)} (horário de Brasília), ${formatDuration(event.durationMinutes)}.`;
}

export function buildEventEmailContent(email: PlannedEmail, ctx: EventEmailContext): EmailContent {
  const base = { footer: footer(ctx) };

  switch (email.kind) {
    case "created": {
      const events = email.eventIds.map((id) => ctx.events.get(id)!).filter(Boolean);
      if (events.length === 1) {
        const event = events[0]!;
        return {
          ...base,
          title: `Novo evento em ${ctx.areaName}: ${event.title}`,
          paragraphs: [whenLine(event), excerpt(event.description)].filter((p): p is string => Boolean(p)),
          cta: { label: "Ver evento", url: eventUrl(ctx, event) },
          links: calendarLinks(ctx, event),
          note: "O link da chamada aparece na página do evento 15 minutos antes de começar.",
        };
      }
      return {
        ...base,
        title: `${events.length} novos eventos em ${ctx.areaName}`,
        paragraphs: events.map((event) => `${event.title}: ${formatEmailWhen(event.startsAt)}.`),
        cta: { label: "Ver agenda", url: agendaUrl(ctx) },
        note: "Horários de Brasília. Na página de cada evento dá para adicioná-lo à sua agenda.",
      };
    }

    case "rescheduled": {
      const event = ctx.events.get(email.eventId)!;
      const moved = email.oldStartsAt.getTime() !== event.startsAt.getTime();
      return {
        ...base,
        title: `Evento remarcado: ${event.title}`,
        paragraphs: moved
          ? [
              `Novo horário: ${formatEmailWhen(event.startsAt)} (horário de Brasília), ${formatDuration(event.durationMinutes)}.`,
              `Antes era ${formatEmailWhen(email.oldStartsAt)}.`,
            ]
          : [
              `A duração mudou: agora são ${formatDuration(event.durationMinutes)}, das ${TIME.format(event.startsAt)} às ${TIME.format(memberEventEndsAt(event))}.`,
            ],
        cta: { label: "Ver evento", url: eventUrl(ctx, event) },
        links: calendarLinks(ctx, event),
        note: "Se você já tinha adicionado à sua agenda, adicione de novo com o horário novo e apague o antigo.",
      };
    }

    case "cancelled": {
      const event = ctx.events.get(email.eventId)!;
      return {
        ...base,
        title: `Evento cancelado: ${event.title}`,
        paragraphs: [`Estava marcado para ${formatEmailWhen(event.startsAt)} (horário de Brasília).`],
        cta: { label: "Ver agenda", url: agendaUrl(ctx) },
        note: "Se você tinha adicionado à sua agenda, já pode apagar.",
      };
    }

    case "reminder": {
      const event = ctx.events.get(email.eventId)!;
      return {
        ...base,
        title: `Lembrete: ${event.title}`,
        paragraphs: [whenLine(event), `É em ${ctx.areaName}.`],
        cta: { label: "Abrir evento", url: eventUrl(ctx, event) },
        note: "O link da chamada aparece na página do evento 15 minutos antes de começar.",
      };
    }

    case "videos": {
      const [first] = email.items;
      if (email.items.length === 1 && first) {
        return {
          ...base,
          title: `Novo vídeo em ${ctx.areaName}`,
          paragraphs: [first.title],
          cta: { label: "Assistir", url: first.href ? `${ctx.siteUrl}${first.href}` : agendaUrl(ctx) },
        };
      }
      return {
        ...base,
        title: `${email.items.length} novos vídeos em ${ctx.areaName}`,
        paragraphs: email.items.map((item) => item.title),
        cta: {
          label: "Ver vídeos",
          url: ctx.creatorSlug ? `${ctx.siteUrl}/@${ctx.creatorSlug}/membros/videos` : `${ctx.siteUrl}/my-memberships`,
        },
      };
    }
  }
}

function digest(parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

/** Mesma decisão = mesma chave: rodar de novo não manda outro e-mail. */
export function eventEmailDedupeKey(email: PlannedEmail, events: Map<string, PlanEvent>): string {
  const prefix = `member_${email.kind}/${email.userId}`;
  switch (email.kind) {
    case "created":
      return `${prefix}/${digest([...email.eventIds].sort())}`;
    case "videos":
      return `${prefix}/${digest([...email.notificationIds].sort())}`;
    case "cancelled":
      return `${prefix}/${email.eventId}`;
    case "rescheduled":
    case "reminder": {
      const event = events.get(email.eventId)!;
      return `${prefix}/${email.eventId}/${event.startsAt.toISOString()}/${event.durationMinutes}`;
    }
  }
}
