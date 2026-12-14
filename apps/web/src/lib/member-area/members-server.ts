import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { isMembershipActive } from "@vippin/core/domain/member-area";
import type { MembershipStatus } from "@vippin/core/models/member-area";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { type CreatorCancelCause, cancelLiveSubscriptions } from "@/lib/member-subscriptions/cancel-server";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import type { MemberAreaMemberJson } from "@vippin/supabase/infrastructure/supabase/supabase-member-area-repository";

/**
 * Gestão de membros pelo criador (Route Handlers em `/api/member-area/members`).
 *
 * A escrita em `memberships` não tem policy para o browser: achar o usuário
 * por e-mail ou @ exige ler `profiles` de quem não tem perfil público. Por
 * isso estas funções usam a service role, SEMPRE depois de confirmar que o
 * usuário logado é o dono da área.
 */

export class MemberAreaApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

const MEMBERSHIP_COLUMNS =
  "id, area_id, plan_id, user_id, status, active_until, source, added_by, canceled_at, muted_until, created_at, updated_at";

type MembershipRow = {
  id: string;
  area_id: string;
  plan_id: string;
  user_id: string;
  status: string;
  active_until: string | null;
  source: string;
  added_by: string | null;
  canceled_at: string | null;
  muted_until: string | null;
  created_at: string;
  updated_at: string;
};

type MemberProfileRow = {
  id: string;
  name: string | null;
  display_name: string | null;
  creator_name: string | null;
  slug: string | null;
  email: string | null;
  avatar_path: string | null;
  avatar_url: string | null;
};

const PROFILE_COLUMNS =
  "id, name, display_name, creator_name, slug, email, avatar_path, avatar_url";

export interface OwnedArea {
  id: string;
  creatorId: string;
}

/** Usuário logado + a área dele. 401 sem sessão, 404 sem área. */
export async function requireOwnedArea(): Promise<OwnedArea> {
  const server = await createSupabaseServerClient();
  const {
    data: { user },
  } = await server.auth.getUser();
  if (!user) throw new MemberAreaApiError("Não autenticado.", 401);

  const { data: area, error } = await server
    .from("member_areas")
    .select("id, creator_id")
    .eq("creator_id", user.id)
    .maybeSingle();
  if (error) throw new MemberAreaApiError(error.message, 500);
  if (!area) {
    throw new MemberAreaApiError("Crie sua área de membros primeiro.", 404);
  }
  return { id: area.id as string, creatorId: area.creator_id as string };
}

/** "joao@gmail.com" → "jo***@gmail.com". */
export function maskEmail(email: string | null): string | undefined {
  if (!email) return undefined;
  const [local, domain] = email.split("@");
  if (!local || !domain) return undefined;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function toMemberJson(
  row: MembershipRow,
  planName: string,
  profile: MemberProfileRow | undefined
): MemberAreaMemberJson {
  return {
    id: row.id,
    areaId: row.area_id,
    planId: row.plan_id,
    userId: row.user_id,
    status: row.status as MemberAreaMemberJson["status"],
    activeUntil: row.active_until,
    source: row.source as MemberAreaMemberJson["source"],
    addedBy: row.added_by ?? undefined,
    canceledAt: row.canceled_at,
    mutedUntil: row.muted_until,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    planName,
    user: {
      id: row.user_id,
      name:
        profile?.creator_name ??
        profile?.name ??
        profile?.display_name ??
        "Usuário",
      slug: profile?.slug ?? undefined,
      maskedEmail: maskEmail(profile?.email ?? null),
      avatarPath: profile?.avatar_path ?? undefined,
      avatarUrl: profile?.avatar_url ?? undefined,
    },
  };
}

async function hydrateMembers(
  admin: SupabaseClient,
  rows: MembershipRow[]
): Promise<MemberAreaMemberJson[]> {
  if (rows.length === 0) return [];

  const userIds = [...new Set(rows.map((row) => row.user_id))];
  const planIds = [...new Set(rows.map((row) => row.plan_id))];

  const [{ data: profiles, error: profilesError }, { data: plans, error: plansError }] =
    await Promise.all([
      admin.from("profiles").select(PROFILE_COLUMNS).in("id", userIds),
      admin.from("member_plans").select("id, name").in("id", planIds),
    ]);
  if (profilesError) throw new MemberAreaApiError(profilesError.message, 500);
  if (plansError) throw new MemberAreaApiError(plansError.message, 500);

  const profileById = new Map(
    ((profiles ?? []) as MemberProfileRow[]).map((profile) => [profile.id, profile])
  );
  const planNameById = new Map(
    ((plans ?? []) as { id: string; name: string }[]).map((plan) => [plan.id, plan.name])
  );

  return rows.map((row) =>
    toMemberJson(row, planNameById.get(row.plan_id) ?? "Plano", profileById.get(row.user_id))
  );
}

export async function listAreaMembers(areaId: string): Promise<MemberAreaMemberJson[]> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("memberships")
    .select(MEMBERSHIP_COLUMNS)
    .eq("area_id", areaId)
    .order("created_at", { ascending: false });
  if (error) throw new MemberAreaApiError(error.message, 500);
  return hydrateMembers(admin, (data ?? []) as MembershipRow[]);
}

async function requirePlanOfArea(
  admin: SupabaseClient,
  areaId: string,
  planId: string
): Promise<void> {
  const { data: plan, error } = await admin
    .from("member_plans")
    .select("id, area_id, is_active")
    .eq("id", planId)
    .maybeSingle();
  if (error) throw new MemberAreaApiError(error.message, 500);
  if (!plan || plan.area_id !== areaId) {
    throw new MemberAreaApiError("Plano não encontrado.", 404);
  }
  if (!plan.is_active) {
    throw new MemberAreaApiError("Esse plano está arquivado. Escolha outro.", 400);
  }
}

async function findUserByIdentifier(
  admin: SupabaseClient,
  identifier: { kind: "email" | "slug"; value: string }
): Promise<{ id: string } | null> {
  const query = admin.from("profiles").select("id").limit(1);
  const { data, error } =
    identifier.kind === "email"
      ? // ilike para ignorar maiúsculas; escapa `%`/`_` para não virar curinga.
        await query.ilike("email", identifier.value.replace(/[\\%_]/g, "\\$&"))
      : await query.eq("slug", identifier.value);
  if (error) throw new MemberAreaApiError(error.message, 500);
  return (data?.[0] as { id: string } | undefined) ?? null;
}

/**
 * Adiciona o usuário como membro (ou reativa quem saiu), no plano escolhido.
 * Sem prazo (`active_until` nulo): o acesso vale até o criador remover.
 */
export async function addAreaMember(
  area: OwnedArea,
  identifier: { kind: "email" | "slug"; value: string },
  planId: string
): Promise<MemberAreaMemberJson> {
  const admin = createSupabaseAdminClient();
  await requirePlanOfArea(admin, area.id, planId);

  const target = await findUserByIdentifier(admin, identifier);
  if (!target) {
    throw new MemberAreaApiError(
      identifier.kind === "email"
        ? "Nenhuma conta na Vippin com esse e-mail. Peça para a pessoa entrar uma vez antes."
        : "Nenhum perfil com esse @.",
      404
    );
  }
  if (target.id === area.creatorId) {
    throw new MemberAreaApiError("Você já tem acesso à sua própria área.", 400);
  }

  const { data: existing, error: existingError } = await admin
    .from("memberships")
    .select("id, status, active_until")
    .eq("area_id", area.id)
    .eq("user_id", target.id)
    .maybeSingle();
  if (existingError) throw new MemberAreaApiError(existingError.message, 500);
  if (
    existing &&
    isMembershipActive({
      status: existing.status as MembershipStatus,
      activeUntil: existing.active_until ? new Date(existing.active_until) : undefined,
    })
  ) {
    throw new MemberAreaApiError("Essa pessoa já é membro da sua área.", 409);
  }
  await cancelMemberSubscriptions(area.id, target.id, "manual_access");

  const { data: saved, error } = await admin
    .from("memberships")
    .upsert(
      {
        area_id: area.id,
        user_id: target.id,
        plan_id: planId,
        status: "ativa",
        active_until: null,
        canceled_at: null,
        source: "manual",
        added_by: area.creatorId,
      },
      { onConflict: "area_id,user_id" }
    )
    .select(MEMBERSHIP_COLUMNS)
    .single();
  if (error) throw new MemberAreaApiError(error.message, 500);

  const [member] = await hydrateMembers(admin, [saved as MembershipRow]);
  return member!;
}

async function requireMembershipOfArea(
  admin: SupabaseClient,
  areaId: string,
  membershipId: string
): Promise<MembershipRow> {
  const { data, error } = await admin
    .from("memberships")
    .select(MEMBERSHIP_COLUMNS)
    .eq("id", membershipId)
    .maybeSingle();
  if (error) throw new MemberAreaApiError(error.message, 500);
  if (!data || data.area_id !== areaId) {
    throw new MemberAreaApiError("Membro não encontrado.", 404);
  }
  return data as MembershipRow;
}

/**
 * Cancela na AbacatePay a assinatura viva do membro (D16). Falhou: o erro
 * sobe e nada muda aqui, para não tirar o acesso de quem segue sendo cobrado.
 */
async function cancelMemberSubscriptions(
  areaId: string,
  userId: string,
  cause: CreatorCancelCause
): Promise<void> {
  try {
    await cancelLiveSubscriptions({ areaId, userId }, cause);
  } catch (error) {
    console.error("[membros] falha ao cancelar a assinatura:", error);
    throw new MemberAreaApiError(
      "Não foi possível cancelar a assinatura dessa pessoa na AbacatePay. Tente de novo.",
      502
    );
  }
}

/**
 * Tira o acesso na hora (status `cancelada`); o histórico fica. Quem assina
 * tem a assinatura cancelada antes (para de ser cobrado).
 */
export async function removeAreaMember(area: OwnedArea, membershipId: string): Promise<void> {
  const admin = createSupabaseAdminClient();
  const membership = await requireMembershipOfArea(admin, area.id, membershipId);
  await cancelMemberSubscriptions(area.id, membership.user_id, "member_removed");
  if (membership.status === "cancelada") return;

  const { error } = await admin
    .from("memberships")
    // `access_cut_at` fica mesmo se a pessoa assinar de novo: nada pago antes
    // da remoção volta a valer (ver recomputeAccessAfterReversal).
    .update({ status: "cancelada", canceled_at: new Date().toISOString(), access_cut_at: new Date().toISOString() })
    .eq("id", membershipId);
  if (error) throw new MemberAreaApiError(error.message, 500);
}

/** Devolve o acesso a quem foi removido (mesmo plano, se ainda ativo). */
export async function reactivateAreaMember(
  area: OwnedArea,
  membershipId: string,
  planId?: string
): Promise<void> {
  const admin = createSupabaseAdminClient();
  const membership = await requireMembershipOfArea(admin, area.id, membershipId);
  if (
    isMembershipActive({
      status: membership.status as MembershipStatus,
      activeUntil: membership.active_until ? new Date(membership.active_until) : undefined,
    })
  ) {
    return;
  }

  const targetPlanId = planId ?? membership.plan_id;
  await requirePlanOfArea(admin, area.id, targetPlanId);
  // Acesso manual não convive com cobrança: a assinatura viva é cancelada.
  await cancelMemberSubscriptions(area.id, membership.user_id, "manual_access");

  const { error } = await admin
    .from("memberships")
    .update({
      status: "ativa",
      canceled_at: null,
      active_until: null,
      plan_id: targetPlanId,
      // Devolver o acesso à mão vira acesso manual (sem prazo), mesmo para
      // quem chegou por assinatura.
      source: "manual",
    })
    .eq("id", membershipId);
  if (error) throw new MemberAreaApiError(error.message, 500);
}

export async function changeAreaMemberPlan(
  area: OwnedArea,
  membershipId: string,
  planId: string
): Promise<void> {
  const admin = createSupabaseAdminClient();
  const membership = await requireMembershipOfArea(admin, area.id, membershipId);
  // Quem assina fica no plano que paga: a renovação regrava o plano da
  // assinatura, e o valor cobrado não mudaria. Trocar de plano = assinar
  // de novo (não há troca de plano no v1).
  if (
    membership.source === "subscription" &&
    isMembershipActive({
      status: membership.status as MembershipStatus,
      activeUntil: membership.active_until ? new Date(membership.active_until) : undefined,
    })
  ) {
    throw new MemberAreaApiError(
      "O plano de quem assina segue a assinatura. Para mudar, a pessoa cancela e assina o outro plano.",
      409
    );
  }
  await requirePlanOfArea(admin, area.id, planId);

  const { error } = await admin
    .from("memberships")
    .update({ plan_id: planId })
    .eq("id", membershipId);
  if (error) throw new MemberAreaApiError(error.message, 500);
}

/** Silencia (não publica na comunidade até `until`) ou tira o silêncio (null). */
export async function setAreaMemberMute(
  area: OwnedArea,
  membershipId: string,
  until: Date | null
): Promise<void> {
  const admin = createSupabaseAdminClient();
  await requireMembershipOfArea(admin, area.id, membershipId);

  const { error } = await admin
    .from("memberships")
    .update({ muted_until: until ? until.toISOString() : null })
    .eq("id", membershipId);
  if (error) throw new MemberAreaApiError(error.message, 500);
}

/** Membership de um usuário na área (para a moderação a partir de um post). */
export async function findAreaMembershipIdByUser(
  area: OwnedArea,
  userId: string
): Promise<string> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("memberships")
    .select("id")
    .eq("area_id", area.id)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new MemberAreaApiError(error.message, 500);
  if (!data) throw new MemberAreaApiError("Membro não encontrado.", 404);
  return data.id as string;
}

export function memberAreaErrorResponse(error: unknown): Response {
  if (error instanceof MemberAreaApiError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  const message = error instanceof Error ? error.message : "Erro inesperado.";
  return Response.json({ error: message }, { status: 500 });
}
