import "server-only";

import { MEMBER_DIRECTORY_PAGE_SIZE, sanitizePeopleQuery } from "@vippin/core/domain/community";
import { MEMBERSHIP_ACCESS_STATUSES, membershipStatusGrantsAccess } from "@vippin/core/domain/member-area";
import type { CommunityMembersPage, CommunityPerson } from "@vippin/core/models/community";
import type { MembershipStatus } from "@vippin/core/models/member-area";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { MemberAreaApiError } from "@/lib/member-area/members-server";

/**
 * Leituras da comunidade que o browser não pode fazer sozinho: nome e foto de
 * membros sem perfil público (consumidores não têm `slug`). Usa a service
 * role SEMPRE depois de confirmar que o usuário logado participa da área.
 */

export interface CommunityViewer {
  userId: string;
  areaId: string;
  creatorId: string;
  isOwner: boolean;
}

/** 401 sem sessão; 403 se não é dono nem membro ativo de área publicada. */
export async function requireCommunityAccess(areaId: string): Promise<CommunityViewer> {
  const server = await createSupabaseServerClient();
  const {
    data: { user },
  } = await server.auth.getUser();
  if (!user) throw new MemberAreaApiError("Não autenticado.", 401);

  const admin = createSupabaseAdminClient();
  const { data: area, error } = await admin
    .from("member_areas")
    .select("id, creator_id, status")
    .eq("id", areaId)
    .maybeSingle();
  if (error) throw new MemberAreaApiError(error.message, 500);
  if (!area) throw new MemberAreaApiError("Área não encontrada.", 404);

  const viewer: CommunityViewer = {
    userId: user.id,
    areaId: area.id as string,
    creatorId: area.creator_id as string,
    isOwner: area.creator_id === user.id,
  };
  if (viewer.isOwner) return viewer;

  if (area.status !== "active") {
    throw new MemberAreaApiError("Você não participa desta área.", 403);
  }

  const { data: membership, error: membershipError } = await admin
    .from("memberships")
    .select("status, active_until")
    .eq("area_id", areaId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membershipError) throw new MemberAreaApiError(membershipError.message, 500);

  const activeUntil = membership?.active_until ? new Date(membership.active_until) : null;
  const active =
    !!membership &&
    membershipStatusGrantsAccess(membership.status as MembershipStatus) &&
    (!activeUntil || activeUntil.getTime() > Date.now());
  if (!active) throw new MemberAreaApiError("Você não participa desta área.", 403);

  return viewer;
}

type PersonRow = {
  id: string;
  name: string | null;
  display_name: string | null;
  creator_name: string | null;
  slug: string | null;
  avatar_path: string | null;
  avatar_url: string | null;
};

const PERSON_COLUMNS = "id, name, display_name, creator_name, slug, avatar_path, avatar_url";

function toPerson(row: PersonRow, creatorId: string): CommunityPerson {
  return {
    id: row.id,
    name: row.creator_name ?? row.name ?? row.display_name ?? "Usuário",
    slug: row.slug ?? undefined,
    avatarPath: row.avatar_path ?? undefined,
    avatarUrl: row.avatar_url ?? undefined,
    isOwner: row.id === creatorId,
  };
}

/**
 * Perfis de quem já passou pela área (dono e qualquer membership, mesmo
 * removida: autores de posts antigos continuam com nome).
 */
export async function getCommunityPeople(
  viewer: CommunityViewer,
  userIds: string[]
): Promise<CommunityPerson[]> {
  const ids = [...new Set(userIds)].slice(0, 100);
  if (ids.length === 0) return [];

  const admin = createSupabaseAdminClient();
  const { data: memberships, error: membershipsError } = await admin
    .from("memberships")
    .select("user_id")
    .eq("area_id", viewer.areaId)
    .in("user_id", ids);
  if (membershipsError) throw new MemberAreaApiError(membershipsError.message, 500);

  const allowed = new Set<string>([
    ...((memberships ?? []) as { user_id: string }[]).map((row) => row.user_id),
  ]);
  if (ids.includes(viewer.creatorId)) allowed.add(viewer.creatorId);
  if (allowed.size === 0) return [];

  const { data, error } = await admin
    .from("profiles")
    .select(PERSON_COLUMNS)
    .in("id", [...allowed]);
  if (error) throw new MemberAreaApiError(error.message, 500);

  return ((data ?? []) as PersonRow[]).map((row) => toPerson(row, viewer.creatorId));
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

/** Autocomplete de `@`: dono + membros ativos cujo nome ou @ combina. */
export async function searchCommunityPeople(
  viewer: CommunityViewer,
  query: string
): Promise<CommunityPerson[]> {
  const term = sanitizePeopleQuery(query);
  const like = `%${escapeLike(term)}%`;
  const profileFilter = `creator_name.ilike.${like},name.ilike.${like},display_name.ilike.${like},slug.ilike.${like}`;
  const admin = createSupabaseAdminClient();

  let membersRequest = admin
    .from("memberships")
    .select(`user_id, profiles!memberships_user_id_fkey!inner(${PERSON_COLUMNS})`)
    .eq("area_id", viewer.areaId)
    .in("status", [...MEMBERSHIP_ACCESS_STATUSES])
    .or(`active_until.is.null,active_until.gt.${new Date().toISOString()}`)
    .neq("user_id", viewer.userId)
    .limit(8);
  if (term) membersRequest = membersRequest.or(profileFilter, { referencedTable: "profiles" });

  let ownerRequest = admin.from("profiles").select(PERSON_COLUMNS).eq("id", viewer.creatorId);
  if (term) ownerRequest = ownerRequest.or(profileFilter);

  const [members, owner] = await Promise.all([membersRequest, ownerRequest]);
  if (members.error) throw new MemberAreaApiError(members.error.message, 500);
  if (owner.error) throw new MemberAreaApiError(owner.error.message, 500);

  const rows = [
    ...(viewer.isOwner ? [] : ((owner.data ?? []) as PersonRow[])),
    ...((members.data ?? []) as unknown as { profiles: PersonRow }[]).map((row) => row.profiles),
  ];
  return rows.slice(0, 8).map((row) => toPerson(row, viewer.creatorId));
}

/**
 * "Membros" tab: active members of the area, paginated, with optional search.
 * Public profile data (name, @, photo) plus the plan name as the member's role
 * (Discord-style, asked by the owner on 19/12/2026); never e-mail or payments.
 */
export async function listCommunityMembers(
  viewer: CommunityViewer,
  options: { offset: number; query: string }
): Promise<CommunityMembersPage> {
  const term = sanitizePeopleQuery(options.query);
  const offset = Number.isSafeInteger(options.offset) && options.offset > 0 ? options.offset : 0;
  const like = `%${escapeLike(term)}%`;
  const profileFilter = `creator_name.ilike.${like},name.ilike.${like},display_name.ilike.${like},slug.ilike.${like}`;
  const admin = createSupabaseAdminClient();

  let membersRequest = admin
    .from("memberships")
    .select(`user_id, member_plans ( name ), profiles!memberships_user_id_fkey!inner(${PERSON_COLUMNS})`, {
      count: "exact",
    })
    .eq("area_id", viewer.areaId)
    .in("status", [...MEMBERSHIP_ACCESS_STATUSES])
    .or(`active_until.is.null,active_until.gt.${new Date().toISOString()}`)
    .neq("user_id", viewer.creatorId)
    // user_id breaks ties: rows with the same created_at keep one order, so
    // pages never repeat or skip anyone.
    .order("created_at", { ascending: true })
    .order("user_id", { ascending: true })
    .range(offset, offset + MEMBER_DIRECTORY_PAGE_SIZE - 1);
  if (term) membersRequest = membersRequest.or(profileFilter, { referencedTable: "profiles" });

  let ownerRequest = admin.from("profiles").select(PERSON_COLUMNS).eq("id", viewer.creatorId);
  if (term) ownerRequest = ownerRequest.or(profileFilter);

  const [members, owner] = await Promise.all([
    membersRequest,
    offset === 0 ? ownerRequest : Promise.resolve({ data: [], error: null }),
  ]);
  // Past the end (members left since the last page): an empty page, not an error.
  if (members.error?.code === "PGRST103") return { people: [], total: 0, hasMore: false };
  if (members.error) throw new MemberAreaApiError(members.error.message, 500);
  if (owner.error) throw new MemberAreaApiError(owner.error.message, 500);

  const ownerPeople = ((owner.data ?? []) as PersonRow[]).map((row) => ({
    ...toPerson(row, viewer.creatorId),
    role: "Criador",
  }));
  const memberPeople = (
    (members.data ?? []) as unknown as { profiles: PersonRow; member_plans: { name: string } | null }[]
  ).map((row) => ({
    ...toPerson(row.profiles, viewer.creatorId),
    role: row.member_plans?.name ?? undefined,
  }));
  const total = members.count ?? 0;
  return {
    people: [...ownerPeople, ...memberPeople],
    total,
    hasMore: offset + MEMBER_DIRECTORY_PAGE_SIZE < total,
  };
}
