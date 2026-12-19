import "server-only";

import { cache } from "react";

import { toMemberAreaPreview } from "@/lib/member-area/preview";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";

/**
 * Loaders das páginas públicas (vitrine e produto), deduplicados por request
 * com `cache` do React: `generateMetadata` e a página pedem os mesmos dados e
 * só uma consulta vai ao banco. Cada ida ao Supabase custa uma viagem de rede,
 * então evitar repetidas é o que mais acelera a navegação.
 */

const PROFILE_COLUMNS =
  "id, creator_name, name, slug, socials, avatar_path, avatar_url, ask_me_enabled, ask_me_price_cents, bio, profile_default_tab, storefront_theme";

const STOREFRONT_PRODUCT_COLUMNS =
  "id, type, title, description, price_cents, slug, thumbnail_path, thumbnail_width, thumbnail_height, media_width, media_height";

export const getRequestSupabase = cache(() => createSupabaseServerClient());

export const getRequestUser = cache(async () => {
  const supabase = await getRequestSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

export const getPublicProfile = cache(async (slug: string) => {
  const supabase = await getRequestSupabase();
  const { data } = await supabase
    .from("public_profiles")
    .select(PROFILE_COLUMNS)
    .eq("slug", slug)
    .maybeSingle();
  return data;
});

export const getCreatorProduct = cache(async (creatorId: string, productSlug: string) => {
  const supabase = await getRequestSupabase();
  const { data } = await supabase
    .from("products")
    .select("*")
    .eq("creator_id", creatorId)
    .eq("slug", productSlug)
    .maybeSingle();
  return data;
});

export const getActiveCreatorProducts = cache(async (creatorId: string) => {
  const supabase = await getRequestSupabase();
  const { data } = await supabase
    .from("products")
    .select(STOREFRONT_PRODUCT_COLUMNS)
    .eq("creator_id", creatorId)
    .eq("status", "active")
    .eq("type", "physical")
    .order("created_at", { ascending: false });
  return data ?? [];
});

/** Slug da URL (`/@slug`, com ou sem `@`, codificado ou não). */
export function parseCreatorSlug(raw: string): string {
  return decodeURIComponent(raw).replace(/^@/, "");
}

const MEMBER_AREA_COLUMNS = "id, creator_id, name, description, rules, cover_path, banner_path, logo_path, status";

/**
 * Área de membros do criador. A RLS devolve só a área publicada para o
 * público e também o rascunho para o próprio dono.
 */
export const getCreatorMemberArea = cache(async (creatorId: string) => {
  const supabase = await getRequestSupabase();
  const { data } = await supabase
    .from("member_areas")
    .select(MEMBER_AREA_COLUMNS)
    .eq("creator_id", creatorId)
    .maybeSingle();
  return data;
});

/**
 * Cor dos botões que o criador escolheu para a área. Consulta à parte: se a
 * coluna ainda não existir no banco, a área abre com o amarelo padrão.
 */
export const getMemberAreaButtonColor = cache(async (areaId: string): Promise<string | undefined> => {
  const supabase = await getRequestSupabase();
  const { data, error } = await supabase.from("member_areas").select("button_color").eq("id", areaId).maybeSingle();
  if (error || !data) return undefined;
  return (data as { button_color?: string | null }).button_color ?? undefined;
});

/** Páginas opcionais ligadas pelo admin na área (ex.: `jobs`). Público pela RLS. */
export const getMemberAreaPages = cache(async (areaId: string): Promise<string[]> => {
  const supabase = await getRequestSupabase();
  const { data } = await supabase.from("member_area_pages").select("page").eq("area_id", areaId);
  return (data ?? []).map((row) => row.page as string);
});

export const getActiveMemberPlans = cache(async (areaId: string) => {
  const supabase = await getRequestSupabase();
  const { data } = await supabase
    .from("member_plans")
    .select("id, name, price_cents, annual_price_cents, benefits")
    .eq("area_id", areaId)
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  return data ?? [];
});

/**
 * Canais e próximos eventos da apresentação pública da área. Em erro, `null`:
 * a página segue sem essas seções.
 */
export const getMemberAreaPreview = cache(async (areaId: string) => {
  const supabase = await getRequestSupabase();
  const { data, error } = await supabase.rpc("get_member_area_preview", { p_area_id: areaId });
  if (error) return null;
  return toMemberAreaPreview(data);
});
