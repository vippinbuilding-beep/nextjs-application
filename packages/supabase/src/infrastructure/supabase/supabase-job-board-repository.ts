import { supabase } from "../../client/client";
import type { JobBoardStatus, JobPost } from "@vippin/core/models/job-post";
import type { JobBoardRepository } from "@vippin/core/repositories/job-board-repository";
import { JOBS_BOARD_PAGE } from "@vippin/core/domain/job-board";
import {
  JOB_POST_COLUMNS,
  toJobBoardStatus,
  toJobPost,
  type JobBoardStatusRow,
  type JobPostRow,
} from "./job-board-mappers";

/** Teto de segurança: a página carrega tudo e filtra no navegador. */
const MAX_JOBS = 3000;
/** O PostgREST do Supabase corta cada resposta em 1.000 linhas. */
const PAGE = 1000;

export class SupabaseJobBoardRepository implements JobBoardRepository {
  async listOpenJobs(): Promise<JobPost[]> {
    const rows: JobPostRow[] = [];
    for (let from = 0; from < MAX_JOBS; from += PAGE) {
      const { data, error } = await supabase
        .from("job_posts")
        .select(JOB_POST_COLUMNS)
        .order("posted_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      const page = (data ?? []) as unknown as JobPostRow[];
      rows.push(...page);
      if (page.length < PAGE) break;
    }
    return rows.map(toJobPost);
  }

  async getStatus(): Promise<JobBoardStatus> {
    const { data, error } = await supabase
      .from("job_board_status")
      .select("updated_at, checked, counts")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return toJobBoardStatus(data as JobBoardStatusRow | null);
  }

  async isEnabledForArea(areaId: string): Promise<boolean> {
    const { data, error } = await supabase
      .from("member_area_pages")
      .select("page")
      .eq("area_id", areaId)
      .eq("page", JOBS_BOARD_PAGE)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return Boolean(data);
  }
}
