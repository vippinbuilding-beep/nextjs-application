import "server-only";

import { cache } from "react";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

/**
 * Número de vagas abertas para a apresentação pública da área. Quem ainda não
 * é membro não lê `job_board_status` (RLS), então o servidor lê só a contagem
 * com a service role. Nunca devolve vaga nenhuma.
 */
export const getJobsBoardTeaser = cache(async (): Promise<{ openCount: number; sourceCount: number } | null> => {
  try {
    const { data } = await createSupabaseAdminClient()
      .from("job_board_status")
      .select("counts")
      .eq("id", 1)
      .maybeSingle();
    const counts = Object.values((data?.counts ?? {}) as Record<string, unknown>)
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0);
    const openCount = counts.reduce((sum, n) => sum + n, 0);
    return openCount > 0 ? { openCount, sourceCount: counts.length } : null;
  } catch {
    return null;
  }
});
