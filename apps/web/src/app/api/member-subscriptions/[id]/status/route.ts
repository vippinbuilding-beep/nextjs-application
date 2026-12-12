import type { NextRequest } from "next/server";

import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { syncMemberSubscription } from "@/lib/member-subscriptions/sync-server";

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

  // RLS: só o próprio membro (ou o criador) lê a linha.
  const { data: row, error } = await server
    .from("member_subscriptions")
    .select("id, user_id, status")
    .eq("id", id)
    .maybeSingle();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (!row || row.user_id !== user.id) {
    return Response.json({ error: "Assinatura não encontrada." }, { status: 404 });
  }

  let status = row.status as string;
  if (status === "pendente" || status === "expirada") {
    try {
      status = (await syncMemberSubscription(id)).status;
    } catch (err) {
      console.error("[assinatura] falha ao consultar a AbacatePay:", err);
    }
  }
  return Response.json({ status });
}
