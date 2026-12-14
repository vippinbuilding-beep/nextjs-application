import type { NextRequest } from "next/server";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { getSubscriptionGateway } from "@vippin/supabase/factories/payment-factory";
import { claimProviderCall } from "@/lib/member-subscriptions/throttle-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PORTAL_STATUSES = new Set(["ativa", "inadimplente", "cancelada"]);

/**
 * Link do portal do cliente da AbacatePay para o membro trocar o cartão,
 * cancelar ou pedir o reembolso do arrependimento (D17). Trocar o cartão só
 * existe por lá. O link é criado na hora (POST): não vai em `href`.
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const server = await createSupabaseServerClient();
  const {
    data: { user },
  } = await server.auth.getUser();
  if (!user) return Response.json({ error: "Não autenticado." }, { status: 401 });

  // O id do cliente na AbacatePay não é legível pelo browser: lê com a service
  // role depois de conferir o dono.
  const admin = createSupabaseAdminClient();
  const { data: row, error } = await admin
    .from("member_subscriptions")
    .select("user_id, status, abacate_customer_id, abacate_checkout_id")
    .eq("id", id)
    .maybeSingle();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (!row || row.user_id !== user.id) {
    return Response.json({ error: "Assinatura não encontrada." }, { status: 404 });
  }
  if (!PORTAL_STATUSES.has(row.status as string) || !row.abacate_customer_id || !row.abacate_checkout_id) {
    return Response.json({ error: "Essa assinatura não tem pagamento para gerenciar." }, { status: 409 });
  }

  // Uma sessão do portal por vez (cada pedido cria uma na AbacatePay).
  if (!(await claimProviderCall(id, "portal_requested_at"))) {
    return Response.json({ error: "Aguarde alguns segundos e tente de novo." }, { status: 429 });
  }

  try {
    const url = await getSubscriptionGateway().createCustomerPortalUrl({
      customerId: row.abacate_customer_id as string,
      checkoutId: row.abacate_checkout_id as string,
    });
    return Response.json({ url });
  } catch (err) {
    console.error("[assinatura] falha ao abrir o portal:", err);
    return Response.json(
      { error: "Não foi possível abrir a página de pagamento agora. Tente de novo." },
      { status: 502 }
    );
  }
}
