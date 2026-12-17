import { after, type NextRequest } from "next/server";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

import { isCronAuthorized } from "@/lib/cron/auth";
import { runJobsCollect } from "@/lib/job-board/collect";
import { runTriage } from "@/lib/job-board/triage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Margem antes do `maxDuration` para fechar o log e responder. */
const SAFETY_MS = 20_000;

/**
 * Coleta diária das vagas de edição de vídeo (10:00 UTC = 07:00 de Brasília).
 * Dispara os atores do Apify (cada um volta pelo webhook) e lê YT Jobs e
 * Himalayas; a triagem pela IA continua em `after()` até o fim do prazo.
 */
export async function GET(request: NextRequest) {
  if (!isCronAuthorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const startedAt = Date.now();
  const deadline = startedAt + maxDuration * 1000 - SAFETY_MS;

  const summary = await runJobsCollect({ deadline: startedAt + 180_000 }).catch((err) => ({
    error: err instanceof Error ? err.message : String(err),
  }));

  after(async () => {
    await runTriage(createSupabaseAdminClient(), { deadline }).catch((err) =>
      console.error("[job-board] triagem do cron", err instanceof Error ? err.message : err),
    );
  });

  return Response.json(summary);
}

export async function POST(request: NextRequest) {
  return GET(request);
}
