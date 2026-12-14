import type { NextRequest } from "next/server";

import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { CHECKOUT_REUSE_HOURS } from "@vippin/core/domain/member-subscription";
import { syncMemberSubscription } from "@/lib/member-subscriptions/sync-server";
import { claimProviderCall } from "@/lib/member-subscriptions/throttle-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Status da assinatura para a página de volta do checkout (polling). Se ainda
 * estiver pendente, consulta a AbacatePay na hora: o webhook pode atrasar.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const server = await createSupabaseServerClient();
  const {
    data: { user },
  } = await server.auth.getUser();
  if (!user) return Response.json({ error: "Não autenticado." }, { status: 401 });

  // RLS: só o próprio membro lê a linha.
  const { data: row, error } = await server
    .from("member_subscriptions")
    .select("id, user_id, status, created_at")
    .eq("id", id)
    .maybeSingle();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (!row || row.user_id !== user.id) {
    return Response.json({ error: "Assinatura não encontrada." }, { status: 404 });
  }

  let status = row.status as string;
  // Só tentativas recentes (um checkout antigo pago depois é resolvido pelo
  // webhook e pelo cron) e no máximo uma consulta à AbacatePay a cada poucos
  // segundos por assinatura: o polling não pode gastar a chave da plataforma.
  const recent =
    Date.now() - new Date(row.created_at as string).getTime() < CHECKOUT_REUSE_HOURS * 60 * 60 * 1000;
  if ((status === "pendente" || (status === "expirada" && recent)) && (await claimProviderCall(id, "last_reconciled_at"))) {
    try {
      status = (await syncMemberSubscription(id)).status;
    } catch (err) {
      console.error("[assinatura] falha ao consultar a AbacatePay:", err);
    }
  }
  return Response.json({ status });
}
