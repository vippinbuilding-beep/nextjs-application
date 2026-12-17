import { timingSafeEqual } from "crypto";
import { after, type NextRequest } from "next/server";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { JOB_SOURCE_IDS } from "@vippin/core/domain/job-board";
import type { JobSource } from "@vippin/core/models/job-post";

import { runJobsCollect } from "@/lib/job-board/collect";
import { requeueTriage } from "@/lib/job-board/retriage";
import { runTriage } from "@/lib/job-board/triage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SAFETY_MS = 20_000;

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Ações do dashboard sobre as vagas: "collect" (rodar coleta agora),
 * "triage" (triar pendentes) e "retriage" (voltar para a fila com o prompt
 * atual, de uma fonte ou de todas). Auth: `Authorization: Bearer
 * $ADMIN_API_SECRET`, como `/api/admin/escrow`. Responde logo e roda em `after()`.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.ADMIN_API_SECRET;
  const provided = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!secret || !safeEqual(provided, secret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { action?: unknown; source?: unknown } | null;
  const source =
    typeof body?.source === "string" && (JOB_SOURCE_IDS as string[]).includes(body.source)
      ? (body.source as JobSource)
      : null;
  const startedAt = Date.now();
  const deadline = startedAt + maxDuration * 1000 - SAFETY_MS;
  const db = createSupabaseAdminClient();
  const triageLater = () =>
    after(async () => {
      await runTriage(db, { deadline }).catch((err) =>
        console.error("[job-board] triagem (admin)", err instanceof Error ? err.message : err),
      );
    });

  switch (body?.action) {
    case "collect": {
      after(async () => {
        await runJobsCollect({ deadline: startedAt + 180_000, daily: false }).catch((err) =>
          console.error("[job-board] coleta (admin)", err instanceof Error ? err.message : err),
        );
        await runTriage(db, { deadline }).catch(() => {});
      });
      return Response.json({ ok: true, message: "Coleta iniciada." }, { status: 202 });
    }
    case "triage": {
      triageLater();
      return Response.json({ ok: true, message: "Triagem iniciada." }, { status: 202 });
    }
    case "retriage": {
      const queued = await requeueTriage(db, source);
      triageLater();
      return Response.json({ ok: true, message: `${queued} vagas voltaram para a triagem.` }, { status: 202 });
    }
    default:
      return Response.json({ error: "Ação inválida." }, { status: 400 });
  }
}
