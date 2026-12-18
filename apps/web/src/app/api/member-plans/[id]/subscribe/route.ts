import type { NextRequest } from "next/server";

import { isBillingInterval } from "@vippin/core/domain/member-subscription";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { MemberAreaApiError, memberAreaErrorResponse } from "@/lib/member-area/members-server";
import { startSubscription, subscriptionMethod } from "@/lib/member-subscriptions/subscribe-server";
import { getSiteUrl } from "@/lib/metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Começa a assinatura de um plano: devolve a URL do checkout hospedado da
 * AbacatePay (o cartão é digitado lá, nunca na Vippin).
 * Corpo: `{ interval: "month" | "year", method?: "card" | "pix" }`.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: planId } = await params;

  let body: { interval?: unknown; method?: unknown };
  try {
    body = (await request.json()) as { interval?: unknown; method?: unknown };
  } catch {
    return Response.json({ error: "Requisição inválida." }, { status: 400 });
  }
  if (!isBillingInterval(body?.interval)) {
    return Response.json({ error: "Escolha mensal ou anual." }, { status: 400 });
  }

  try {
    const server = await createSupabaseServerClient();
    const {
      data: { user },
    } = await server.auth.getUser();
    if (!user) throw new MemberAreaApiError("Entre na sua conta para assinar.", 401);

    const result = await startSubscription({
      userId: user.id,
      planId,
      interval: body.interval,
      method: subscriptionMethod(body.method),
      // Site configurado quando houver (não depende do Host da requisição).
      origin: process.env.NEXT_PUBLIC_SITE_URL ? getSiteUrl() : request.nextUrl.origin,
    });
    return Response.json(result);
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}
