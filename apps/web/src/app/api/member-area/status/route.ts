import { after, type NextRequest } from "next/server";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { hasPayoutDetails } from "@/lib/profile/payout-details";
import {
  cancelLiveSubscriptions,
  countLiveSubscriptions,
  releaseChargesHeldForUnpublish,
} from "@/lib/member-subscriptions/cancel-server";
import {
  memberAreaErrorResponse,
  requireOwnedArea,
} from "@/lib/member-area/members-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Até quantas assinaturas a rota cancela antes de responder. */
const INLINE_CANCEL_LIMIT = 10;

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

    // O browser não muda o status (gatilho `member_areas_status_server_only`):
    // só esta rota, com a service role, depois de conferir o dono.
    const admin = createSupabaseAdminClient();
    if (status === "active") {
      // A área publicada vende assinaturas: sem os dados para receber, todo
      // checkout seria recusado (o banco também barra).
      const { data: creator, error: creatorError } = await admin
        .from("profiles")
        .select("name, birth_date, pix_key")
        .eq("id", area.creatorId)
        .maybeSingle();
      if (creatorError) return Response.json({ error: creatorError.message }, { status: 500 });
      if (
        !hasPayoutDetails({
          name: creator?.name ?? undefined,
          birthDate: creator?.birth_date ?? undefined,
          pixKey: creator?.pix_key ?? undefined,
        })
      ) {
        return Response.json(
          { error: "Complete seus dados para receber (nome, data de nascimento e chave PIX) antes de publicar." },
          { status: 409 }
        );
      }
    }
    const { error } = await admin.from("member_areas").update({ status }).eq("id", area.id);
    if (error) return Response.json({ error: error.message }, { status: 400 });

    if (status === "active") {
      // O acesso de quem pagou volta junto: o repasse retido ao tirar do ar sai.
      await releaseChargesHeldForUnpublish(area.id).catch((err) =>
        console.error("[membros] não liberou o repasse retido ao republicar:", err)
      );
      return Response.json({ status, canceledSubscriptions: 0 });
    }

    // Fora do ar ninguém pode seguir sendo cobrado (D16). Área grande: o
    // cancelamento roda depois da resposta (não estoura o tempo da
    // requisição); o que sobrar, o cron diário cancela.
    const live = await countLiveSubscriptions(area.id);
    if (live > INLINE_CANCEL_LIMIT) {
      after(async () => {
        // Republicada antes de o cancelamento rodar: ninguém perde a assinatura.
        const { data: current } = await admin.from("member_areas").select("status").eq("id", area.id).maybeSingle();
        if (current?.status !== "draft") return;
        await cancelLiveSubscriptions({ areaId: area.id }, "area_unpublished", "criador", {
          stopIfRepublished: true,
        }).catch((err) =>
          console.error("[membros] cancelamento em segundo plano ao tirar do ar falhou; o cron completa:", err)
        );
      });
      return Response.json({ status, canceledSubscriptions: null, cancelPending: false, inBackground: true });
    }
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
