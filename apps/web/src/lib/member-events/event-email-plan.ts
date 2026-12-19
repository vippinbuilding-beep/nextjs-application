import type { MemberEvent } from "@vippin/core/models/member-event";

/**
 * Quais avisos da agenda viram e-mail (regras puras, sem banco).
 *
 * Os avisos nascem no banco (triggers e pg_cron) e entram no app na hora. O
 * e-mail sai depois, pela rota `/api/cron/member-event-emails`, e segue estas
 * regras para não virar spam:
 *
 *   - espera 10 min sem edição no evento (o criador costuma ajustar horário e
 *     texto várias vezes), a não ser que ele comece em menos de 2 h;
 *   - criado e cancelado antes do e-mail sair: nenhum e-mail;
 *   - criado e depois remarcado: um e-mail só, de evento novo, com o horário
 *     final; remarcado e voltou para o horário de antes: nenhum e-mail;
 *   - vários eventos novos (ou vídeos) da mesma área: um e-mail com a lista;
 *   - lembrete de 24 h não sai se a pessoa recebeu e-mail do evento nas
 *     últimas 12 h, nem se faltar menos de 1 h;
 *   - nada sai para evento que já começou, nem para quem desligou os e-mails
 *     da agenda daquela área.
 *
 * O lembrete de 15 min (link liberado) fica só no app: e-mail chega tarde.
 */

export const EVENT_EMAIL_TYPES = [
  "event_created",
  "event_rescheduled",
  "event_cancelled",
  "event_reminder_24h",
  "recording_published",
] as const;
export type EventEmailType = (typeof EVENT_EMAIL_TYPES)[number];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const EVENT_EMAIL_DEBOUNCE_MS = 10 * MINUTE;
const URGENT_MS = 2 * HOUR;
const REMINDER_MIN_LEAD_MS = HOUR;
export const REMINDER_QUIET_MS = 12 * HOUR;

export interface PendingNotification {
  id: string;
  userId: string;
  type: EventEmailType;
  createdAt: Date;
  /** Texto do aviso in-app (no vídeo, é o título dele). */
  body: string;
  href?: string;
  metadata: Record<string, unknown>;
}

export type PlanEvent = Pick<
  MemberEvent,
  "id" | "areaId" | "slug" | "title" | "description" | "startsAt" | "durationMinutes" | "status" | "updatedAt"
>;

export interface EventEmailPlanContext {
  events: Map<string, PlanEvent>;
  /** `userId:areaId` de quem desligou os e-mails da agenda da área. */
  optedOut: Set<string>;
  /** `userId:eventId` de quem recebeu e-mail de evento novo/remarcado há menos de 12 h. */
  recentlyEmailed: Set<string>;
  now: Date;
}

export type PlannedEmail =
  | { kind: "created"; userId: string; areaId: string; eventIds: string[]; notificationIds: string[] }
  | {
      kind: "rescheduled";
      userId: string;
      areaId: string;
      eventId: string;
      oldStartsAt: Date;
      oldDurationMinutes: number;
      notificationIds: string[];
    }
  | { kind: "cancelled"; userId: string; areaId: string; eventId: string; notificationIds: string[] }
  | { kind: "reminder"; userId: string; areaId: string; eventId: string; notificationIds: string[] }
  | {
      kind: "videos";
      userId: string;
      areaId: string;
      items: { title: string; href?: string }[];
      notificationIds: string[];
    };

export interface EventEmailPlan {
  emails: PlannedEmail[];
  /** Decididos sem e-mail: marcar como vistos. O resto (nem aqui nem em `emails`) espera. */
  skip: string[];
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

export function planEventEmails(
  notifications: PendingNotification[],
  ctx: EventEmailPlanContext
): EventEmailPlan {
  const now = ctx.now.getTime();
  const emails: PlannedEmail[] = [];
  const skip: string[] = [];

  const byEvent = new Map<string, PendingNotification[]>();
  const videos = new Map<string, PendingNotification[]>();

  for (const n of notifications) {
    if (n.type === "recording_published") {
      const areaId = str(n.metadata.areaId);
      if (!areaId || ctx.optedOut.has(`${n.userId}:${areaId}`)) {
        skip.push(n.id);
        continue;
      }
      const key = `${n.userId}:${areaId}`;
      videos.set(key, [...(videos.get(key) ?? []), n]);
      continue;
    }
    const eventId = str(n.metadata.eventId);
    if (!eventId) {
      skip.push(n.id);
      continue;
    }
    const key = `${n.userId}:${eventId}`;
    byEvent.set(key, [...(byEvent.get(key) ?? []), n]);
  }

  const created = new Map<string, { userId: string; areaId: string; eventIds: string[]; ids: string[] }>();

  for (const group of byEvent.values()) {
    const ids = group.map((n) => n.id);
    const { userId } = group[0]!;
    const event = ctx.events.get(str(group[0]!.metadata.eventId)!);
    if (!event || ctx.optedOut.has(`${userId}:${event.areaId}`)) {
      skip.push(...ids);
      continue;
    }

    const has = (type: EventEmailType) => group.some((n) => n.type === type);
    const start = event.startsAt.getTime();
    const end = start + event.durationMinutes * MINUTE;
    const settled =
      event.updatedAt.getTime() <= now - EVENT_EMAIL_DEBOUNCE_MS || start <= now + URGENT_MS;
    const changes = has("event_created") || has("event_rescheduled") || has("event_cancelled");
    if (changes && !settled) continue; // espera o criador parar de mexer

    if (event.status === "cancelled") {
      // Nunca recebeu e-mail do evento: também não recebe do cancelamento.
      if (has("event_cancelled") && !has("event_created") && now < end) {
        emails.push({ kind: "cancelled", userId, areaId: event.areaId, eventId: event.id, notificationIds: ids });
      } else {
        skip.push(...ids);
      }
      continue;
    }

    if (now >= start) {
      skip.push(...ids);
      continue;
    }

    if (has("event_created")) {
      const key = `${userId}:${event.areaId}`;
      const entry = created.get(key) ?? { userId, areaId: event.areaId, eventIds: [], ids: [] };
      entry.eventIds.push(event.id);
      entry.ids.push(...ids);
      created.set(key, entry);
      continue;
    }

    const reschedules = group
      .filter((n) => n.type === "event_rescheduled")
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    if (reschedules.length > 0) {
      const first = reschedules[0]!.metadata;
      const oldStartsAt = new Date(str(first.oldStartsAt) ?? Number.NaN);
      const oldDurationMinutes = Number(first.oldDurationMinutes);
      const unchanged =
        oldStartsAt.getTime() === start && oldDurationMinutes === event.durationMinutes;
      if (Number.isNaN(oldStartsAt.getTime()) || !Number.isFinite(oldDurationMinutes) || unchanged) {
        skip.push(...ids);
      } else {
        emails.push({
          kind: "rescheduled",
          userId,
          areaId: event.areaId,
          eventId: event.id,
          oldStartsAt,
          oldDurationMinutes,
          notificationIds: ids,
        });
      }
      continue;
    }

    if (
      has("event_reminder_24h") &&
      start - now > REMINDER_MIN_LEAD_MS &&
      !ctx.recentlyEmailed.has(`${userId}:${event.id}`)
    ) {
      emails.push({ kind: "reminder", userId, areaId: event.areaId, eventId: event.id, notificationIds: ids });
    } else {
      skip.push(...ids);
    }
  }

  for (const entry of created.values()) {
    emails.push({
      kind: "created",
      userId: entry.userId,
      areaId: entry.areaId,
      eventIds: entry.eventIds.sort((a, b) => {
        const ea = ctx.events.get(a)!.startsAt.getTime();
        const eb = ctx.events.get(b)!.startsAt.getTime();
        return ea - eb;
      }),
      notificationIds: entry.ids,
    });
  }

  for (const [key, group] of videos) {
    const [userId, areaId] = key.split(":") as [string, string];
    emails.push({
      kind: "videos",
      userId,
      areaId,
      items: group
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((n) => ({ title: n.body, href: n.href })),
      notificationIds: group.map((n) => n.id),
    });
  }

  return { emails, skip };
}
