import type { NextRequest } from "next/server";

import { buildMemberEventIcs } from "@/lib/member-events/ics";
import { requireMemberEventAccess } from "@/lib/member-events/events-server";
import { memberAreaErrorResponse } from "@/lib/member-area/members-server";
import { toAbsoluteUrl } from "@/lib/metadata";
import { memberEventPath } from "@vippin/core/domain/member-event";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "Adicionar à agenda": `.ics` do evento para quem tem acesso. Leva a página
 * do evento na Vippin, nunca o link do Meet.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    const { event, areaName, creatorSlug } = await requireMemberEventAccess(id);
    const pageUrl = toAbsoluteUrl(
      creatorSlug ? memberEventPath(creatorSlug, event.slug) : "/my-memberships"
    );
    const body = buildMemberEventIcs({ event, areaName, pageUrl });

    return new Response(body, {
      headers: {
        "content-type": "text/calendar; charset=utf-8",
        // inline: no iPhone/Mac o Safari abre "Adicionar ao Calendário" direto,
        // em vez de salvar um arquivo.
        "content-disposition": `inline; filename="${event.slug}.ics"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}
