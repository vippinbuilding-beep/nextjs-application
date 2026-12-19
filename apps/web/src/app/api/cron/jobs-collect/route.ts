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
 * Coleta das vagas de edição de vídeo, duas vezes por dia: 11:00 UTC (08:00
 * de Brasília) e 21:00 UTC (18:00, com `?turno=tarde`). São dois crons
 * diários no `vercel.json`, o que o plano Hobby aceita. Dispara os atores do
 * Apify (cada um volta pelo webhook) e lê YT Jobs e Himalayas; a triagem
 * pela IA continua em `after()` até o fim do prazo. Só a coleta da manhã
 * confere os alertas do dia.
 */
export async function GET(request: NextRequest) {
  if (!isCronAuthorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const startedAt = Date.now();
  const deadline = startedAt + maxDuration * 1000 - SAFETY_MS;

  const daily = request.nextUrl.searchParams.get("turno") !== "tarde";
  const summary = await runJobsCollect({ deadline: startedAt + 180_000, daily }).catch((err) => ({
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
