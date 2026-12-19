import { supabase } from "../../client/client";
import { MEMBER_AREAS_BUCKET } from "../../constants/buckets";
import {
  isMembershipActive,
  MEMBERSHIP_ACCESS_STATUSES,
  normalizeButtonColor,
} from "@vippin/core/domain/member-area";
import type {
  MemberArea,
  MemberAreaMember,
  MemberAreaStatus,
  MemberAreaSummary,
  MemberPlan,
  Membership,
  MembershipSource,
  MembershipStatus,
  MyMembership,
  MyMembershipSubscription,
} from "@vippin/core/models/member-area";
import type {
  AddMemberInput,
  MemberAreaInput,
  MemberAreaRepository,
  MemberPlanInput,
} from "@vippin/core/repositories/member-area-repository";

const AREAS = "member_areas";
const PLANS = "member_plans";
const MEMBERSHIPS = "memberships";

type MemberAreaRow = {
  id: string;
  creator_id: string;
  name: string;
  description: string | null;
  rules: string | null;
  cover_path: string | null;
  cover_mime: string | null;
  banner_path?: string | null;
  banner_mime?: string | null;
  logo_path?: string | null;
  logo_mime?: string | null;
  button_color?: string | null;
  status: string;
  created_at: string | null;
  updated_at: string | null;
};

type MemberPlanRow = {
  id: string;
  area_id: string;
  name: string;
  price_cents: number;
  annual_price_cents?: number | null;
  benefits: string | null;
  sort_order: number | null;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
};

export type MembershipRow = {
  id: string;
  area_id: string;
  plan_id: string;
  user_id: string;
  status: string;
  active_until: string | null;
  source: string;
  added_by: string | null;
  canceled_at: string | null;
  muted_until?: string | null;
  created_at: string | null;
  updated_at: string | null;
};

function mapWriteError(error: { code?: string; message: string }): Error {
  if (error.message.includes("member_plans_active_limit")) {
    return new Error("Você pode ter no máximo 5 planos ativos.");
  }
  if (error.code === "23514") {
    if (error.message.includes("member_areas_name")) {
      return new Error("O nome da área precisa ter entre 2 e 80 caracteres.");
    }
    if (error.message.includes("member_plans_name")) {
      return new Error("O nome do plano precisa ter entre 2 e 60 caracteres.");
    }
    if (error.message.includes("member_plans_price")) {
      return new Error("Informe um preço mensal entre R$ 5,00 e R$ 1.000,00.");
    }
    return new Error("Algum campo passou do limite. Confira e tente de novo.");
  }
  if (error.code === "42501") {
    return new Error("Você não tem permissão para alterar esta área.");
  }
  return new Error(error.message);
}

async function readApiError(response: Response, fallback: string): Promise<Error> {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return new Error(body?.error ?? fallback);
}

function emptyToNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export class SupabaseMemberAreaRepository implements MemberAreaRepository {
  async getByCreator(creatorId: string): Promise<MemberArea | null> {
    const { data, error } = await supabase
      .from(AREAS)
      .select("*")
      .eq("creator_id", creatorId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toMemberArea(data as MemberAreaRow) : null;
  }

  async save(creatorId: string, data: MemberAreaInput): Promise<MemberArea> {
    const row = {
      creator_id: creatorId,
      name: data.name.trim(),
      description: emptyToNull(data.description),
      rules: emptyToNull(data.rules),
      ...(data.buttonColor !== undefined && { button_color: normalizeButtonColor(data.buttonColor) }),
    };

    const { data: saved, error } = await supabase
      .from(AREAS)
      .upsert(row, { onConflict: "creator_id" })
      .select("*")
      .single();
    if (error) throw mapWriteError(error);
    return toMemberArea(saved as MemberAreaRow);
  }

  async setStatus(
    _areaId: string,
    status: MemberAreaStatus
  ): Promise<{ cancelPending: boolean; inBackground: boolean }> {
    // Pelo servidor: tirar do ar cancela as assinaturas na AbacatePay.
    const response = await fetch("/api/member-area/status", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!response.ok) throw await readApiError(response, "Não foi possível mudar o status.");
    const body = (await response.json().catch(() => null)) as
      | { cancelPending?: boolean; inBackground?: boolean }
      | null;
    return { cancelPending: body?.cancelPending === true, inBackground: body?.inBackground === true };
  }

  uploadCover(areaId: string, file: File): Promise<MemberArea> {
    return this.uploadImage(areaId, file, "cover");
  }

  uploadBanner(areaId: string, file: File): Promise<MemberArea> {
    return this.uploadImage(areaId, file, "banner");
  }

  uploadLogo(areaId: string, file: File): Promise<MemberArea> {
    return this.uploadImage(areaId, file, "logo");
  }

  async removeLogo(areaId: string): Promise<void> {
    const { error } = await supabase
      .from(AREAS)
      .update({ logo_path: null, logo_mime: null })
      .eq("id", areaId);
    if (error) throw mapWriteError(error);
  }

  async removeBanner(areaId: string): Promise<void> {
    const { error } = await supabase
      .from(AREAS)
      .update({ banner_path: null, banner_mime: null })
      .eq("id", areaId);
    if (error) throw mapWriteError(error);
  }

  private async uploadImage(areaId: string, file: File, kind: "cover" | "banner" | "logo"): Promise<MemberArea> {
    const response = await fetch(`/api/member-areas/${areaId}/upload-url`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: file.name,
        contentType: file.type || undefined,
        size: file.size,
        kind,
      }),
    });
    if (!response.ok) {
      throw await readApiError(
        response,
        kind === "banner"
          ? "Falha ao preparar o envio do banner."
          : kind === "logo"
            ? "Falha ao preparar o envio da logo."
            : "Falha ao preparar o envio da capa.",
      );
    }

    const { path, token } = (await response.json()) as { path: string; token: string };
    const mime = file.type || "image/jpeg";

    const { error: uploadError } = await supabase.storage
      .from(MEMBER_AREAS_BUCKET)
      .uploadToSignedUrl(path, token, file, { contentType: mime });
    if (uploadError) throw new Error(uploadError.message);

    const { data, error } = await supabase
      .from(AREAS)
      .update({ [`${kind}_path`]: path, [`${kind}_mime`]: mime })
      .eq("id", areaId)
      .select("*")
      .single();
    if (error) throw mapWriteError(error);
    return toMemberArea(data as MemberAreaRow);
  }

  async removeCover(areaId: string): Promise<void> {
    const { error } = await supabase
      .from(AREAS)
      .update({ cover_path: null, cover_mime: null })
      .eq("id", areaId);
    if (error) throw mapWriteError(error);
  }

  async listPlans(areaId: string): Promise<MemberPlan[]> {
    const { data, error } = await supabase
      .from(PLANS)
      .select("*")
      .eq("area_id", areaId)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (data as MemberPlanRow[]).map(toMemberPlan);
  }

  async createPlan(areaId: string, data: MemberPlanInput): Promise<MemberPlan> {
    const existing = await this.listPlans(areaId);
    const sortOrder =
      existing.length > 0 ? Math.max(...existing.map((plan) => plan.sortOrder)) + 1 : 0;

    const { data: row, error } = await supabase
      .from(PLANS)
      .insert({
        area_id: areaId,
        name: data.name.trim(),
        price_cents: data.priceCents,
        annual_price_cents: data.annualPriceCents ?? null,
        benefits: emptyToNull(data.benefits),
        sort_order: sortOrder,
      })
      .select("*")
      .single();
    if (error) throw mapWriteError(error);
    return toMemberPlan(row as MemberPlanRow);
  }

  async updatePlan(planId: string, data: Partial<MemberPlanInput>): Promise<void> {
    const row: Partial<MemberPlanRow> = {};
    if (data.name !== undefined) row.name = data.name.trim();
    if (data.priceCents !== undefined) row.price_cents = data.priceCents;
    if (data.annualPriceCents !== undefined) row.annual_price_cents = data.annualPriceCents;
    if (data.benefits !== undefined) row.benefits = emptyToNull(data.benefits);

    const { error } = await supabase.from(PLANS).update(row).eq("id", planId);
    if (error) throw mapWriteError(error);
  }

  async setPlanActive(planId: string, isActive: boolean): Promise<void> {
    const { error } = await supabase
      .from(PLANS)
      .update({ is_active: isActive })
      .eq("id", planId);
    if (error) throw mapWriteError(error);
  }

  async listMembers(): Promise<MemberAreaMember[]> {
    const response = await fetch("/api/member-area/members", { cache: "no-store" });
    if (!response.ok) {
      throw await readApiError(response, "Não foi possível carregar os membros.");
    }
    const { members } = (await response.json()) as { members: MemberAreaMemberJson[] };
    return members.map(fromMemberJson);
  }

  async addMember(data: AddMemberInput): Promise<MemberAreaMember> {
    const response = await fetch("/api/member-area/members", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!response.ok) {
      throw await readApiError(response, "Não foi possível adicionar o membro.");
    }
    const { member } = (await response.json()) as { member: MemberAreaMemberJson };
    return fromMemberJson(member);
  }

  async removeMember(membershipId: string): Promise<void> {
    const response = await fetch(`/api/member-area/members/${membershipId}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      throw await readApiError(response, "Não foi possível remover o membro.");
    }
  }

  async reactivateMember(membershipId: string): Promise<void> {
    const response = await fetch(`/api/member-area/members/${membershipId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reactivate: true }),
    });
    if (!response.ok) {
      throw await readApiError(response, "Não foi possível devolver o acesso.");
    }
  }

  async setMemberMute(membershipId: string, until: Date | null): Promise<void> {
    const response = await fetch(`/api/member-area/members/${membershipId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mutedUntil: until ? until.toISOString() : null }),
    });
    if (!response.ok) throw await readApiError(response, "Não foi possível mudar o silêncio.");
  }

  async changeMemberPlan(membershipId: string, planId: string): Promise<void> {
    const response = await fetch(`/api/member-area/members/${membershipId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ planId }),
    });
    if (!response.ok) {
      throw await readApiError(response, "Não foi possível trocar o plano.");
    }
  }

  async listMySummaries(): Promise<MemberAreaSummary[]> {
    const { data, error } = await supabase.rpc("get_my_member_area_summaries");
    if (error) throw new Error(error.message);
    return (
      (data ?? []) as {
        area_id: string;
        unread_count: number;
        next_event_starts_at: string | null;
      }[]
    ).map((row) => ({
      areaId: row.area_id,
      unreadCount: row.unread_count,
      nextEventStartsAt: row.next_event_starts_at ? new Date(row.next_event_starts_at) : undefined,
    }));
  }

  async listMyMemberships(userId: string): Promise<MyMembership[]> {
    const { data, error } = await supabase
      .from(MEMBERSHIPS)
      .select(
        "*, member_plans ( name ), member_areas ( id, name, description, cover_path, logo_path, creator_id, status )"
      )
      .eq("user_id", userId)
      .in("status", [...MEMBERSHIP_ACCESS_STATUSES])
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);

    type Row = MembershipRow & {
      member_plans: { name: string } | null;
      member_areas: {
        id: string;
        name: string;
        description: string | null;
        cover_path: string | null;
        logo_path?: string | null;
        creator_id: string;
        status: string;
      } | null;
    };

    // Área em rascunho volta nula pela RLS; prazo vencido não dá acesso.
    const rows = ((data ?? []) as Row[]).filter(
      (row) =>
        row.member_areas?.status === "active" &&
        isMembershipActive(toMembership(row))
    );
    if (rows.length === 0) return [];

    const creatorIds = [...new Set(rows.map((row) => row.member_areas!.creator_id))];
    const { data: creators, error: creatorsError } = await supabase
      .from("public_profiles")
      .select("id, creator_name, name, slug")
      .in("id", creatorIds);
    if (creatorsError) throw new Error(creatorsError.message);

    const creatorById = new Map(
      (creators ?? []).map((creator) => [creator.id as string, creator])
    );

    // Assinatura que mantém cada membership (o browser só lê as colunas
    // liberadas por grant; `select("*")` seria recusado).
    const subscribedIds = rows
      .filter((row) => row.source === "subscription")
      .map((row) => row.id);
    const subscriptionByMembership = new Map<string, MyMembershipSubscription>();
    if (subscribedIds.length > 0) {
      const { data: subscriptions, error: subscriptionsError } = await supabase
        .from("member_subscriptions")
        .select(
          "id, membership_id, interval, amount_cents, status, current_period_end, canceled_at, checkout_method, card_brand, card_last_four, created_at"
        )
        .in("membership_id", subscribedIds)
        .order("created_at", { ascending: false });
      if (subscriptionsError) throw new Error(subscriptionsError.message);
      for (const sub of (subscriptions ?? []) as SubscriptionSummaryRow[]) {
        // A mais recente de cada membership.
        if (!sub.membership_id || subscriptionByMembership.has(sub.membership_id)) continue;
        subscriptionByMembership.set(sub.membership_id, toSubscriptionSummary(sub));
      }
    }

    return rows.map((row) => {
      const area = row.member_areas!;
      const creator = creatorById.get(area.creator_id);
      return {
        ...toMembership(row),
        planName: row.member_plans?.name ?? "Plano",
        subscription: subscriptionByMembership.get(row.id),
        area: {
          id: area.id,
          name: area.name,
          description: area.description ?? undefined,
          coverPath: area.cover_path ?? undefined,
          logoPath: area.logo_path ?? undefined,
          creatorId: area.creator_id,
          creatorName:
            (creator?.creator_name as string | null) ??
            (creator?.name as string | null) ??
            "Criador",
          creatorSlug: (creator?.slug as string | null) ?? undefined,
        },
      };
    });
  }
}

/** Formato JSON das rotas `/api/member-area/members` (datas como string). */
export type MemberAreaMemberJson = Omit<
  MemberAreaMember,
  "activeUntil" | "canceledAt" | "mutedUntil" | "createdAt" | "updatedAt"
> & {
  activeUntil: string | null;
  canceledAt: string | null;
  mutedUntil: string | null;
  createdAt: string;
  updatedAt: string;
};

function fromMemberJson(json: MemberAreaMemberJson): MemberAreaMember {
  return {
    ...json,
    activeUntil: json.activeUntil ? new Date(json.activeUntil) : undefined,
    canceledAt: json.canceledAt ? new Date(json.canceledAt) : undefined,
    mutedUntil: json.mutedUntil ? new Date(json.mutedUntil) : undefined,
    createdAt: new Date(json.createdAt),
    updatedAt: new Date(json.updatedAt),
  };
}

export function toMemberArea(row: MemberAreaRow): MemberArea {
  return {
    id: row.id,
    creatorId: row.creator_id,
    name: row.name,
    description: row.description ?? undefined,
    rules: row.rules ?? undefined,
    coverPath: row.cover_path ?? undefined,
    coverMime: row.cover_mime ?? undefined,
    bannerPath: row.banner_path ?? undefined,
    bannerMime: row.banner_mime ?? undefined,
    logoPath: row.logo_path ?? undefined,
    logoMime: row.logo_mime ?? undefined,
    buttonColor: row.button_color ?? undefined,
    status: row.status as MemberAreaStatus,
    createdAt: row.created_at ? new Date(row.created_at) : new Date(),
    updatedAt: row.updated_at ? new Date(row.updated_at) : new Date(),
  };
}

type SubscriptionSummaryRow = {
  id: string;
  membership_id: string | null;
  interval: "month" | "year";
  amount_cents: number;
  status: MyMembershipSubscription["status"];
  current_period_end: string | null;
  canceled_at: string | null;
  checkout_method: MyMembershipSubscription["paymentMethod"];
  card_brand: string | null;
  card_last_four: string | null;
};

function toSubscriptionSummary(row: SubscriptionSummaryRow): MyMembershipSubscription {
  return {
    id: row.id,
    interval: row.interval,
    amountCents: row.amount_cents,
    status: row.status,
    currentPeriodEnd: row.current_period_end ? new Date(row.current_period_end) : undefined,
    canceledAt: row.canceled_at ? new Date(row.canceled_at) : undefined,
    paymentMethod: row.checkout_method,
    cardBrand: row.card_brand ?? undefined,
    cardLastFour: row.card_last_four ?? undefined,
  };
}

export function toMemberPlan(row: MemberPlanRow): MemberPlan {
  return {
    id: row.id,
    areaId: row.area_id,
    name: row.name,
    priceCents: row.price_cents,
    annualPriceCents: row.annual_price_cents ?? undefined,
    benefits: row.benefits ?? undefined,
    sortOrder: row.sort_order ?? 0,
    isActive: row.is_active,
    createdAt: row.created_at ? new Date(row.created_at) : new Date(),
    updatedAt: row.updated_at ? new Date(row.updated_at) : new Date(),
  };
}

export function toMembership(row: MembershipRow): Membership {
  return {
    id: row.id,
    areaId: row.area_id,
    planId: row.plan_id,
    userId: row.user_id,
    status: row.status as MembershipStatus,
    activeUntil: row.active_until ? new Date(row.active_until) : undefined,
    source: row.source as MembershipSource,
    addedBy: row.added_by ?? undefined,
    canceledAt: row.canceled_at ? new Date(row.canceled_at) : undefined,
    mutedUntil: row.muted_until ? new Date(row.muted_until) : undefined,
    createdAt: row.created_at ? new Date(row.created_at) : new Date(),
    updatedAt: row.updated_at ? new Date(row.updated_at) : new Date(),
  };
}
