import type { NextRequest } from "next/server";

import { readMeetUrl, requireMemberEventAccess } from "@/lib/member-events/events-server";
import { memberAreaErrorResponse } from "@/lib/member-area/members-server";
import { isMemberEventJoinOpen, memberEventJoinWindow } from "@vippin/core/domain/member-event";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Link do Google Meet do evento. Sai só para quem tem acesso (dono, ou
 * membro ativo do plano certo) e, para membros, só de 15 min antes do início
 * até 1 h depois do fim. Fora disso, `url: null`. Sem acesso: 404 (não diz se
 * o evento existe). O dono sempre recebe o link, para testar antes.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    const access = await requireMemberEventAccess(id);
    const { event, isOwner } = access;
    const { opensAt, closesAt } = memberEventJoinWindow(event);

    const canJoin = isOwner || isMemberEventJoinOpen(event);
    const url = canJoin && event.status !== "cancelled" ? await readMeetUrl(event.id) : null;

    return Response.json(
      { url, opensAt: opensAt.toISOString(), closesAt: closesAt.toISOString() },
      { headers: { "cache-control": "private, no-store" } }
    );
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}
