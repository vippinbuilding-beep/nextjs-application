import { after, type NextRequest } from "next/server";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

import { handleApifyRunFinished } from "@/lib/job-board/apify-webhook";
import { isApifyWebhookAuthorized } from "@/lib/job-board/config";
import { runTriage } from "@/lib/job-board/triage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SAFETY_MS = 20_000;

/**
 * O Apify avisa aqui quando uma execução das vagas termina. O segredo vai na
 * URL (o Apify não manda cabeçalho próprio em webhook ad hoc). O corpo só
 * diz qual execução foi; o resto é lido de novo na API do Apify. Responde
 * logo e processa em `after()`.
 */
export async function POST(request: NextRequest) {
  const secret = request.nextUrl.searchParams.get("secret");
  if (!isApifyWebhookAuthorized(secret, process.env.APIFY_WEBHOOK_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as {
    eventData?: { actorRunId?: unknown };
    resource?: { id?: unknown };
  } | null;
  const runId = body?.eventData?.actorRunId ?? body?.resource?.id;
  if (typeof runId !== "string" || !/^[A-Za-z0-9]{8,40}$/.test(runId)) {
    return Response.json({ error: "Execução inválida" }, { status: 400 });
  }

  const deadline = Date.now() + maxDuration * 1000 - SAFETY_MS;
  after(async () => {
    try {
      const result = await handleApifyRunFinished(runId);
      if (result.handled) await runTriage(createSupabaseAdminClient(), { deadline });
    } catch (err) {
      console.error("[job-board] webhook do Apify", runId, err instanceof Error ? err.message : err);
    }
  });
  return Response.json({ ok: true }, { status: 202 });
}
