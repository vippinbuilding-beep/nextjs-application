import type { NextRequest } from "next/server";

import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import {
  cancelLiveSubscriptions,
  countLiveSubscriptions,
} from "@/lib/member-subscriptions/cancel-server";
import {
  memberAreaErrorResponse,
  requireOwnedArea,
} from "@/lib/member-area/members-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Quantas assinaturas pagas a área tem (a UI avisa antes de tirar do ar). */
export async function GET() {
  try {
    const area = await requireOwnedArea();
    return Response.json({ liveSubscriptions: await countLiveSubscriptions(area.id) });
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}

/**
 * Publica ou tira a área do ar. Tirar do ar cancela as assinaturas na
 * AbacatePay (D16).
 */
export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { status?: unknown } | null;
  const status = body?.status;
  if (status !== "active" && status !== "draft") {
    return Response.json({ error: "Status inválido." }, { status: 400 });
  }

  try {
    const area = await requireOwnedArea();

    // Com a sessão do criador: valem as regras do banco (RLS e publicação).
    const server = await createSupabaseServerClient();
    const { error } = await server.from("member_areas").update({ status }).eq("id", area.id);
    if (error) return Response.json({ error: error.message }, { status: 400 });

    if (status === "active") return Response.json({ status, canceledSubscriptions: 0 });

    // Fora do ar ninguém pode seguir sendo cobrado (D16). Se a AbacatePay
    // falhar agora, o cron diário cancela o que sobrou.
    try {
      const canceled = await cancelLiveSubscriptions({ areaId: area.id }, "area_unpublished");
      return Response.json({ status, canceledSubscriptions: canceled });
    } catch (cancelError) {
      console.error("[membros] falha ao cancelar assinaturas ao tirar do ar:", cancelError);
      return Response.json({ status, canceledSubscriptions: null, cancelPending: true });
    }
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}
