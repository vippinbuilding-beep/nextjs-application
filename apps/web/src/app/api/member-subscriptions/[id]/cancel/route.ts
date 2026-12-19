import type { NextRequest } from "next/server";

import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import {
  SubscriptionCancelError,
  cancelSubscriptionByMember,
} from "@/lib/member-subscriptions/cancel-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * O membro cancela a própria assinatura: a AbacatePay para de cobrar agora e
 * o acesso segue até o fim do período pago (D13).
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

  try {
    const { activeUntil } = await cancelSubscriptionByMember(id, user.id);
    return Response.json({ status: "cancelada", activeUntil: activeUntil?.toISOString() ?? null });
  } catch (error) {
    if (error instanceof SubscriptionCancelError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error("[assinatura] falha ao cancelar:", error);
    return Response.json(
      { error: "Não foi possível cancelar agora. Tente de novo em alguns minutos." },
      { status: 502 }
    );
  }
}
