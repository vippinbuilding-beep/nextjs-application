import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { JobSource } from "@vippin/core/models/job-post";

/**
 * Devolve as vagas abertas para a fila da triagem (prompt novo, ou para
 * corrigir uma fonte). A vaga continua no ar com a triagem antiga até a nova
 * chegar. Devolve quantas voltaram.
 */
export async function requeueTriage(db: SupabaseClient, source: JobSource | null): Promise<number> {
  let query = db
    .from("job_posts")
    .update({ triage_version: null, triage_attempts: 0, triage_claimed_at: null })
    .eq("is_open", true);
  if (source) query = query.eq("source", source);
  const { data, error } = await query.select("id");
  if (error) throw new Error(`job_posts (retriar): ${error.message}`);
  return (data ?? []).length;
}
