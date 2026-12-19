import "server-only";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import {
  toMemberEvent,
  type MemberEventRow,
} from "@vippin/supabase/infrastructure/supabase/supabase-member-event-repository";
import {
  AGENDA_UNSUBSCRIBE_API_PATH,
  AGENDA_UNSUBSCRIBE_PATH,
  agendaUnsubscribeParams,
} from "@/lib/email/agenda-unsubscribe";
import { renderEmail } from "@/lib/email/layout";
import { enqueueEmail, resolveRecipientEmail, type AdminClient } from "@/lib/email/notification-emails";
import { isEmailEnabled } from "@/lib/email/resend";
import { buildEventEmailContent, eventEmailDedupeKey } from "@/lib/member-events/event-email-content";
import {
  EVENT_EMAIL_TYPES,
  REMINDER_QUIET_MS,
  planEventEmails,
  type EventEmailType,
  type PendingNotification,
  type PlanEvent,
} from "@/lib/member-events/event-email-plan";

/**
 * Transforma os avisos da agenda (gravados pelo banco) em e-mail. Chamado a
 * cada 5 min pelo pg_cron (via pg_net) e, de reserva, pelo cron diário. As
 * regras de quando mandar estão em `event-email-plan.ts`.
 */

const EVENT_COLUMNS =
  "id, area_id, slug, title, description, starts_at, duration_minutes, cover_path, cover_mime, plan_ids, status, cancelled_at, created_at, updated_at";
const MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;
const BATCH = 500;

export interface MemberEventEmailsSummary {
  pending: number;
  sent: number;
  failed: number;
  skipped: number;
  waiting: number;
}

interface NotificationRow {
  id: string;
  user_id: string;
  type: EventEmailType;
  body: string;
  href: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

function chunks<T>(items: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function markChecked(admin: AdminClient, ids: string[], outboxId?: string | null): Promise<void> {
  for (const part of chunks(ids)) {
    const { error } = await admin
      .from("notifications")
      .update({ email_checked_at: new Date().toISOString(), ...(outboxId ? { email_outbox_id: outboxId } : {}) })
      .in("id", part);
    if (error) console.error("[event-emails] failed to mark notifications:", error.message);
  }
}

export async function runMemberEventEmails(now = new Date()): Promise<MemberEventEmailsSummary> {
  const summary: MemberEventEmailsSummary = { pending: 0, sent: 0, failed: 0, skipped: 0, waiting: 0 };
  const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  if (!isEmailEnabled() || !site) return summary;

  const admin = createSupabaseAdminClient();
  const { data: rows, error } = await admin
    .from("notifications")
    .select("id, user_id, type, body, href, metadata, created_at")
    .is("email_checked_at", null)
    .in("type", [...EVENT_EMAIL_TYPES])
    .gte("created_at", new Date(now.getTime() - MAX_AGE_MS).toISOString())
    .order("created_at", { ascending: true })
    .limit(BATCH);
  if (error) throw new Error(error.message);

  const notifications: PendingNotification[] = ((rows ?? []) as NotificationRow[]).map((row) => ({
    id: row.id,
    userId: row.user_id,
    type: row.type,
    body: row.body,
    href: row.href ?? undefined,
    metadata: row.metadata ?? {},
    createdAt: new Date(row.created_at),
  }));
  summary.pending = notifications.length;
  if (notifications.length === 0) return summary;

  const meta = (n: PendingNotification, key: string) =>
    typeof n.metadata[key] === "string" ? (n.metadata[key] as string) : undefined;
  const userIds = [...new Set(notifications.map((n) => n.userId))];
  const eventIds = [...new Set(notifications.map((n) => meta(n, "eventId")).filter((id): id is string => !!id))];

  const events = new Map<string, PlanEvent>();
  for (const part of chunks(eventIds)) {
    const { data, error: eventsError } = await admin.from("events").select(EVENT_COLUMNS).in("id", part);
    if (eventsError) throw new Error(eventsError.message);
    for (const row of (data ?? []) as MemberEventRow[]) {
      const event = toMemberEvent(row);
      events.set(event.id, event);
    }
  }

  const areaIds = [
    ...new Set([
      ...[...events.values()].map((e) => e.areaId),
      ...notifications.map((n) => meta(n, "areaId")).filter((id): id is string => !!id),
    ]),
  ];

  const areas = new Map<string, { name: string; creatorSlug: string | null }>();
  if (areaIds.length) {
    const { data, error: areasError } = await admin
      .from("member_areas")
      .select("id, name, creator_id")
      .in("id", areaIds);
    if (areasError) throw new Error(areasError.message);
    const areaRows = (data ?? []) as { id: string; name: string; creator_id: string }[];
    const { data: creators } = await admin
      .from("profiles")
      .select("id, slug")
      .in("id", [...new Set(areaRows.map((a) => a.creator_id))]);
    const slugs = new Map(((creators ?? []) as { id: string; slug: string | null }[]).map((p) => [p.id, p.slug]));
    for (const a of areaRows) areas.set(a.id, { name: a.name, creatorSlug: slugs.get(a.creator_id) ?? null });
  }

  const optedOut = new Set<string>();
  if (areaIds.length) {
    for (const part of chunks(userIds)) {
      const { data, error: membershipError } = await admin
        .from("memberships")
        .select("user_id, area_id")
        .eq("event_emails", false)
        .in("area_id", areaIds)
        .in("user_id", part);
      if (membershipError) throw new Error(membershipError.message);
      for (const m of (data ?? []) as { user_id: string; area_id: string }[]) optedOut.add(`${m.user_id}:${m.area_id}`);
    }
  }

  const recentlyEmailed = new Set<string>();
  if (eventIds.length) {
    for (const part of chunks(userIds)) {
      const { data, error: recentError } = await admin
        .from("notifications")
        .select("user_id, metadata")
        .in("type", ["event_created", "event_rescheduled"])
        .in("user_id", part)
        .in("metadata->>eventId", eventIds)
        .not("email_outbox_id", "is", null)
        .gte("email_checked_at", new Date(now.getTime() - REMINDER_QUIET_MS).toISOString());
      if (recentError) throw new Error(recentError.message);
      for (const r of (data ?? []) as { user_id: string; metadata: Record<string, unknown> | null }[]) {
        const eventId = r.metadata?.eventId;
        if (typeof eventId === "string") recentlyEmailed.add(`${r.user_id}:${eventId}`);
      }
    }
  }

  const plan = planEventEmails(notifications, { events, optedOut, recentlyEmailed, now });
  await markChecked(admin, plan.skip);
  summary.skipped = plan.skip.length;
  summary.waiting =
    notifications.length - plan.skip.length - plan.emails.reduce((sum, e) => sum + e.notificationIds.length, 0);

  const recipients = new Map<string, string | null>();
  for (const email of plan.emails) {
    const area = areas.get(email.areaId);
    if (!area) {
      await markChecked(admin, email.notificationIds);
      summary.skipped += email.notificationIds.length;
      continue;
    }

    if (!recipients.has(email.userId)) {
      recipients.set(email.userId, await resolveRecipientEmail(admin, email.userId));
    }
    const to = recipients.get(email.userId);
    if (!to) {
      await markChecked(admin, email.notificationIds);
      summary.skipped += email.notificationIds.length;
      continue;
    }

    const unsubscribe = agendaUnsubscribeParams(email.userId, email.areaId);
    const query = unsubscribe ? new URLSearchParams({ ...unsubscribe }).toString() : null;
    const rendered = renderEmail(
      buildEventEmailContent(email, {
        siteUrl: site,
        areaName: area.name,
        creatorSlug: area.creatorSlug,
        events,
        unsubscribeUrl: query ? `${site}${AGENDA_UNSUBSCRIBE_PATH}?${query}` : null,
      })
    );

    const result = await enqueueEmail(admin, {
      dedupeKey: eventEmailDedupeKey(email, events),
      userId: email.userId,
      type: `member_event_${email.kind}`,
      to,
      rendered,
      // Descadastro em um clique (RFC 8058): Gmail e Yahoo mostram "Cancelar inscrição".
      headers: query
        ? {
            "List-Unsubscribe": `<${site}${AGENDA_UNSUBSCRIBE_API_PATH}?${query}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          }
        : undefined,
    });

    // Erro de fila: fica para a próxima rodada.
    if (result.status === "error") continue;
    await markChecked(admin, email.notificationIds, result.outboxId);
    if (result.status === "failed") summary.failed += 1;
    else summary.sent += 1;
  }

  return summary;
}
