import type { NextRequest } from "next/server";

import { parseSubscriptionBilling } from "@vippin/core/domain/member-checkout";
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
 * Billing is required. Email comes from the authenticated account.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: planId } = await params;

  let body: { interval?: unknown; method?: unknown; billing?: unknown };
  try {
    body = await request.json();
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

    if (!user.email?.trim()) {
      throw new MemberAreaApiError("Sua conta precisa de um e-mail para assinar.", 400);
    }
    const method = subscriptionMethod(body.method);
    let billing;
    try {
      billing = parseSubscriptionBilling(body.billing, method);
    } catch (error) {
      throw new MemberAreaApiError(error instanceof Error ? error.message : "Dados inválidos.", 400);
    }

    const result = await startSubscription({
      billing,
      email: user.email.trim(),
      userId: user.id,
      planId,
      interval: body.interval,
      method,
      // Site configurado quando houver (não depende do Host da requisição).
      origin: process.env.NEXT_PUBLIC_SITE_URL ? getSiteUrl() : request.nextUrl.origin,
    });
    return Response.json(result);
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}
