import "server-only";

import { isMembershipActive } from "@vippin/core/domain/member-area";
import type { MembershipStatus } from "@vippin/core/models/member-area";
import type { MemberEvent } from "@vippin/core/models/member-event";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import {
  toMemberEvent,
  type MemberEventRow,
} from "@vippin/supabase/infrastructure/supabase/supabase-member-event-repository";
import { MemberAreaApiError } from "@/lib/member-area/members-server";

const EVENT_COLUMNS =
  "id, area_id, slug, title, description, starts_at, duration_minutes, cover_path, cover_mime, plan_ids, status, cancelled_at, created_at, updated_at";

export interface MemberEventAccess {
  userId: string;
  event: MemberEvent;
  isOwner: boolean;
  creatorId: string;
  creatorSlug: string | null;
  areaName: string;
}

/**
 * Mesma regra de `private.has_membership_access(area, plan_ids)`, checada
 * explicitamente (e não pela RLS de `events`): no PR 5 a linha do evento pode
 * ficar pública para quem compra a gravação, mas o link e a agenda continuam
 * só para membros. Usa a service role depois de saber quem está logado.
 *
 * 401 sem sessão; 404 se o evento não existe ou o usuário não tem acesso
 * (não revela que o evento existe).
 */
export async function requireMemberEventAccess(eventId: string): Promise<MemberEventAccess> {
  const server = await createSupabaseServerClient();
  const {
    data: { user },
  } = await server.auth.getUser();
  if (!user) throw new MemberAreaApiError("Não autenticado.", 401);

  const notFound = new MemberAreaApiError("Evento não encontrado.", 404);
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) throw notFound;

  const admin = createSupabaseAdminClient();
  const { data: row, error } = await admin
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("id", eventId)
    .maybeSingle();
  if (error) throw new MemberAreaApiError(error.message, 500);
  if (!row) throw notFound;
  const event = toMemberEvent(row as MemberEventRow);

  const { data: area, error: areaError } = await admin
    .from("member_areas")
    .select("creator_id, status, name")
    .eq("id", event.areaId)
    .single();
  if (areaError) throw new MemberAreaApiError(areaError.message, 500);

  const { data: creator } = await admin
    .from("profiles")
    .select("slug")
    .eq("id", area.creator_id)
    .maybeSingle();

  const access: MemberEventAccess = {
    userId: user.id,
    event,
    isOwner: area.creator_id === user.id,
    creatorId: area.creator_id as string,
    creatorSlug: (creator?.slug as string | null | undefined) ?? null,
    areaName: area.name as string,
  };
  if (access.isOwner) return access;
  // Buyers already know the linked event, but the purchase never grants Meet access.
  async function denied() {
    const { data } = await admin.from("recording_purchases").select("id")
      .eq("event_id", eventId).eq("buyer_id", access.userId).eq("status", "paid").limit(1).maybeSingle();
    return data ? new MemberAreaApiError("A compra não inclui o encontro ao vivo.", 403) : notFound;
  }
  if (area.status !== "active") throw await denied();

  const { data: membership, error: membershipError } = await admin
    .from("memberships")
    .select("status, active_until, plan_id")
    .eq("area_id", event.areaId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membershipError) throw new MemberAreaApiError(membershipError.message, 500);
  if (!membership) throw await denied();

  const active = isMembershipActive({
    status: membership.status as MembershipStatus,
    activeUntil: membership.active_until ? new Date(membership.active_until) : undefined,
  });
  const inPlan = !event.planIds || event.planIds.includes(membership.plan_id as string);
  if (!active || !inPlan) throw await denied();

  return access;
}

/** Link cadastrado (service role: membros não leem `event_private_links`). */
export async function readMeetUrl(eventId: string): Promise<string | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("event_private_links")
    .select("meet_url")
    .eq("event_id", eventId)
    .maybeSingle();
  if (error) throw new MemberAreaApiError(error.message, 500);
  return (data?.meet_url as string | undefined) ?? null;
}
