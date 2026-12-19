import "server-only";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { JOBS_BOARD_PAGE } from "@vippin/core/domain/job-board";

/**
 * Páginas opcionais da área de membros (por enquanto só "Vagas"). Só o admin
 * liga: `member_area_pages` não tem policy de escrita, então a escrita passa
 * pela service role, aqui no servidor do dashboard.
 */
export interface CreatorJobsBoard {
  areaId: string;
  areaName: string;
  enabled: boolean;
}

export async function getCreatorJobsBoard(creatorId: string): Promise<CreatorJobsBoard | null> {
  const db = createSupabaseAdminClient();
  const { data: area, error } = await db
    .from("member_areas")
    .select("id, name")
    .eq("creator_id", creatorId)
    .maybeSingle();
  if (error) throw new Error(`member_areas: ${error.message}`);
  if (!area) return null;
  const { data: page } = await db
    .from("member_area_pages")
    .select("page")
    .eq("area_id", area.id)
    .eq("page", JOBS_BOARD_PAGE)
    .maybeSingle();
  return { areaId: area.id as string, areaName: area.name as string, enabled: Boolean(page) };
}

export async function setJobsBoardEnabled(areaId: string, enabled: boolean, actorId: string | null): Promise<void> {
  const db = createSupabaseAdminClient();
  const { error } = enabled
    ? await db
        .from("member_area_pages")
        .upsert({ area_id: areaId, page: JOBS_BOARD_PAGE, enabled_by: actorId }, { onConflict: "area_id,page", ignoreDuplicates: true })
    : await db.from("member_area_pages").delete().eq("area_id", areaId).eq("page", JOBS_BOARD_PAGE);
  if (error) throw new Error(`member_area_pages: ${error.message}`);
}
