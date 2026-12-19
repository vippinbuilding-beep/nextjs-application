import type { NextRequest } from "next/server";

import { isCronAuthorized } from "@/lib/cron/auth";
import { runMemberEventEmails } from "@/lib/member-events/event-emails";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * E-mails da agenda da área de membros. Chamado a cada 5 min pelo pg_cron do
 * Supabase via pg_net (`private.kick_member_event_emails`, só quando há aviso
 * esperando), com `Authorization: Bearer $MEMBER_AREA_CRON_SECRET`.
 *
 * Secret próprio, separado do `CRON_SECRET`: trocar este não mexe nos crons
 * de produto físico (e vice-versa). Fica também no Vault do Supabase, como
 * `member_area_cron_secret`.
 */
async function handle(request: NextRequest) {
  if (!isCronAuthorized(request, process.env.MEMBER_AREA_CRON_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return Response.json(await runMemberEventEmails());
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[event-emails] run failed:", message);
    return Response.json({ error: message }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
