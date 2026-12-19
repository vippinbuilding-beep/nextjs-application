import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { canReuseCheckout, resolveSubscribeMethod, type SubscriptionBilling } from "@vippin/core/domain/member-checkout";
import type { SubscriptionPaymentMethod } from "@vippin/core/payments/subscription-gateway";
import { isMembershipActive } from "@vippin/core/domain/member-area";
import {
  CHECKOUT_REUSE_HOURS,
  subscriptionCheckoutOptions,
  planPriceForInterval,
  planProductExternalId,
  subscriptionReturnPath,
} from "@vippin/core/domain/member-subscription";
import type { MembershipStatus } from "@vippin/core/models/member-area";
import type { BillingInterval } from "@vippin/core/models/member-subscription";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { getSubscriptionGateway } from "@vippin/supabase/factories/payment-factory";
import { MemberAreaApiError } from "@/lib/member-area/members-server";
import { hasPayoutDetails } from "@/lib/profile/payout-details";
import { tooManySubscribeAttempts } from "./throttle-server";

export function isPixAutomaticEnabled(): boolean {
  return process.env.PIX_AUTOMATIC_ENABLED === "true";
}

export function subscriptionMethod(value: unknown): SubscriptionPaymentMethod {
  try {
    return resolveSubscribeMethod(value, isPixAutomaticEnabled());
  } catch (error) {
    throw new MemberAreaApiError(error instanceof Error ? error.message : "Método inválido.", 400);
  }
}

type AdminClient = SupabaseClient;

/** Tempo para outra aba terminar de criar o checkout antes de ser substituída. */
const CHECKOUT_CREATION_GRACE_MS = 60_000;

interface PlanContext {
  plan: { id: string; name: string; priceCents: number; annualPriceCents: number | null };
  area: { id: string; name: string; creatorId: string };
  creatorSlug: string;
}

export interface StartSubscriptionResult {
  subscriptionId: string;
  checkoutUrl: string;
}

/** Plano ativo, área publicada e criador apto a receber. */
async function loadPlanContext(admin: AdminClient, planId: string): Promise<PlanContext> {
  const { data: plan, error } = await admin
    .from("member_plans")
    .select("id, name, price_cents, annual_price_cents, is_active, area_id")
    .eq("id", planId)
    .maybeSingle();
  if (error) throw new MemberAreaApiError(error.message, 500);
  if (!plan || !plan.is_active) {
    throw new MemberAreaApiError("Esse plano não está disponível.", 404);
  }

  const { data: area, error: areaError } = await admin
    .from("member_areas")
    .select("id, name, creator_id, status")
    .eq("id", plan.area_id)
    .maybeSingle();
  if (areaError) throw new MemberAreaApiError(areaError.message, 500);
  if (!area || area.status !== "active") {
    throw new MemberAreaApiError("Essa área de membros não está disponível.", 404);
  }

  const { data: creator, error: creatorError } = await admin
    .from("profiles")
    .select("slug, name, birth_date, pix_key")
    .eq("id", area.creator_id)
    .maybeSingle();
  if (creatorError) throw new MemberAreaApiError(creatorError.message, 500);
  if (!creator?.slug) {
    throw new MemberAreaApiError("Essa área de membros não está disponível.", 404);
  }
  // Mesma regra de `public.creator_has_payout_details` (produtos, Me pergunte).
  if (
    !hasPayoutDetails({
      name: creator.name ?? undefined,
      birthDate: creator.birth_date ?? undefined,
      pixKey: creator.pix_key ?? undefined,
    })
  ) {
    throw new MemberAreaApiError(
      "Este criador ainda não pode receber assinaturas. Tente de novo mais tarde.",
      409
    );
  }

  return {
    plan: {
      id: plan.id as string,
      name: plan.name as string,
      priceCents: plan.price_cents as number,
      annualPriceCents: (plan.annual_price_cents as number | null) ?? null,
    },
    area: { id: area.id as string, name: area.name as string, creatorId: area.creator_id as string },
    creatorSlug: creator.slug as string,
  };
}

/**
 * Produto da AbacatePay vigente para o plano, intervalo e preço. Preço novo
 * arquiva o produto antigo só no nosso banco (quem já assina continua nele).
 */
async function ensurePlanProduct(
  admin: AdminClient,
  context: PlanContext,
  interval: BillingInterval,
  priceCents: number
): Promise<string> {
  const { data: current, error } = await admin
    .from("member_plan_products")
    .select("id, price_cents")
    .eq("plan_id", context.plan.id)
    .eq("interval", interval)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw new MemberAreaApiError(error.message, 500);
  if (current && current.price_cents === priceCents) return current.id as string;

  if (current) {
    const { error: archiveError } = await admin
      .from("member_plan_products")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", current.id)
      .is("archived_at", null);
    if (archiveError) throw new MemberAreaApiError(archiveError.message, 500);
  }

  const gateway = getSubscriptionGateway();
  const externalId = planProductExternalId(context.plan.id, interval, priceCents);
  // Uma tentativa anterior pode ter criado o produto lá e falhado aqui.
  let product = await gateway.findRecurringProduct(externalId);
  if (!product) {
    try {
      product = await gateway.createRecurringProduct({
        externalId,
        name: `${context.area.name}: ${context.plan.name} (${interval === "year" ? "anual" : "mensal"})`.slice(0, 120),
        priceCents,
        interval,
      });
    } catch (err) {
      // Outro checkout criou o mesmo produto ao mesmo tempo (externalId repetido).
      product = await gateway.findRecurringProduct(externalId);
      if (!product) throw err;
    }
  }

  // Preço que já existiu (ex.: voltou ao valor antigo): reativa a linha do
  // mesmo produto em vez de duplicar (`abacate_product_id` é único).
  const { data: known, error: knownError } = await admin
    .from("member_plan_products")
    .select("id")
    .eq("abacate_product_id", product.id)
    .maybeSingle();
  if (knownError) throw new MemberAreaApiError(knownError.message, 500);
  if (known) {
    const { error: reviveError } = await admin
      .from("member_plan_products")
      .update({ archived_at: null })
      .eq("id", known.id);
    if (reviveError && reviveError.code !== "23505") {
      throw new MemberAreaApiError(reviveError.message, 500);
    }
    return known.id as string;
  }

  const { data: inserted, error: insertError } = await admin
    .from("member_plan_products")
    .insert({
      plan_id: context.plan.id,
      interval,
      price_cents: priceCents,
      abacate_product_id: product.id,
    })
    .select("id")
    .single();
  if (!insertError) return inserted.id as string;

  // Corrida com outro checkout do mesmo plano: usa o que ganhou.
  if (insertError.code === "23505") {
    const { data: winner, error: winnerError } = await admin
      .from("member_plan_products")
      .select("id, price_cents")
      .eq("plan_id", context.plan.id)
      .eq("interval", interval)
      .is("archived_at", null)
      .maybeSingle();
    if (winnerError) throw new MemberAreaApiError(winnerError.message, 500);
    if (winner && winner.price_cents === priceCents) return winner.id as string;
  }
  throw new MemberAreaApiError(insertError.message, 500);
}

/**
 * Começa (ou retoma) a assinatura de um plano: valida, garante o produto da
 * AbacatePay e cria o checkout hospedado. Devolve a URL do checkout.
 *
 * `origin` monta as URLs de volta (`completionUrl`/`returnUrl`).
 */
export async function startSubscription(input: {
  userId: string;
  email: string;
  billing: SubscriptionBilling;
  planId: string;
  interval: BillingInterval;
  method?: SubscriptionPaymentMethod;
  origin: string;
}): Promise<StartSubscriptionResult> {
  const method = subscriptionMethod(input.method);
  const admin = createSupabaseAdminClient();
  const context = await loadPlanContext(admin, input.planId);

  if (context.area.creatorId === input.userId) {
    throw new MemberAreaApiError("Você já tem acesso à sua própria área.", 400);
  }

  const priceCents = planPriceForInterval(context.plan, input.interval);
  if (priceCents === null) {
    throw new MemberAreaApiError("Esse plano não tem a opção anual.", 400);
  }

  const { data: membership, error: membershipError } = await admin
    .from("memberships")
    .select("status, active_until, source, plan_id")
    .eq("area_id", context.area.id)
    .eq("user_id", input.userId)
    .maybeSingle();
  if (membershipError) throw new MemberAreaApiError(membershipError.message, 500);
  const stillActive =
    !!membership &&
    isMembershipActive({
      status: membership.status as MembershipStatus,
      activeUntil: membership.active_until ? new Date(membership.active_until) : undefined,
    });
  // Quem cancelou a assinatura segue com acesso até o fim do período e pode
  // assinar de novo (voltar atrás ou trocar mensal/anual, D18): o acesso
  // nunca encurta. Uma assinatura ainda viva é recusada logo abaixo.
  if (stillActive && membership!.source !== "subscription") {
    throw new MemberAreaApiError("Você já é membro desta área.", 409);
  }
  // Com acesso pago correndo, só o mesmo plano: a data de acesso nunca
  // encurta, então outro plano herdaria o período pago do anterior
  // (anual barato virando acesso ao plano caro).
  if (stillActive && membership!.plan_id && membership!.plan_id !== input.planId) {
    throw new MemberAreaApiError(
      "Você ainda tem acesso pelo seu plano atual. Para trocar de plano, espere esse acesso acabar.",
      409
    );
  }

  // Assinatura viva da mesma pessoa nesta área.
  const { data: live, error: liveError } = await admin
    .from("member_subscriptions")
    .select("id, status, plan_id, interval, amount_cents, checkout_method, checkout_url, checkout_expires_at, abacate_checkout_id, abacate_customer_id, created_at")
    .eq("area_id", context.area.id)
    .eq("user_id", input.userId)
    .in("status", ["pendente", "ativa", "inadimplente"])
    .maybeSingle();
  if (liveError) throw new MemberAreaApiError(liveError.message, 500);

  const gateway = getSubscriptionGateway();
  if (live) {
    if (live.status !== "pendente") {
      throw new MemberAreaApiError("Você já tem uma assinatura nesta área.", 409);
    }
    // Outra aba está criando o checkout agora: não encerra o dela.
    if (
      !live.checkout_url &&
      Date.now() - new Date(live.created_at as string).getTime() < CHECKOUT_CREATION_GRACE_MS
    ) {
      throw new MemberAreaApiError(
        "Seu pagamento já está sendo preparado. Aguarde alguns segundos.",
        409
      );
    }
  }

  // Cada nova tentativa chama a AbacatePay (apaga o checkout anterior, cria
  // outro): limite por pessoa e área para um loop não gastar a chave da
  // plataforma nem encher a tabela.
  if (await tooManySubscribeAttempts(context.area.id, input.userId)) {
    throw new MemberAreaApiError("Muitas tentativas de assinar. Tente de novo em alguns minutos.", 429);
  }

  const { billing } = input;
  const { id: customerId } = await gateway.createCustomer({
    email: input.email,
    name: billing.name,
    taxId: billing.document,
    cellphone: billing.phone,
    ...(billing.postalCode
      ? {
          address: {
            zipCode: billing.postalCode,
            street: billing.street ?? "",
            number: billing.number ?? "",
            complement: billing.complement,
            neighborhood: billing.district ?? "",
            city: billing.city ?? "",
            state: billing.state ?? "",
          },
        }
      : {}),
  }).catch(() => {
    // Provider errors can echo billing details.
    throw new MemberAreaApiError("Não foi possível preparar o pagamento. Tente de novo.", 502);
  });

  if (live) {
    const reusable = canReuseCheckout(live, {
      customerId,
      planId: context.plan.id,
      interval: input.interval,
      priceCents,
      method,
    });
    if (reusable) {
      return { subscriptionId: live.id as string, checkoutUrl: live.checkout_url as string };
    }
    // Outro plano/intervalo, preço mudou ou link vencido: encerra o anterior.
    if (live.abacate_checkout_id) {
      await gateway.deleteSubscriptionCheckout(live.abacate_checkout_id as string).catch((err) => {
        console.error("[assinatura] não apagou o checkout antigo:", err);
      });
    }
    const { error: expireError } = await admin
      .from("member_subscriptions")
      .update({ status: "expirada" })
      .eq("id", live.id)
      .eq("status", "pendente");
    if (expireError) throw new MemberAreaApiError(expireError.message, 500);
  }

  const productRowId = await ensurePlanProduct(admin, context, input.interval, priceCents);
  const { data: product, error: productError } = await admin
    .from("member_plan_products")
    .select("abacate_product_id")
    .eq("id", productRowId)
    .single();
  if (productError) throw new MemberAreaApiError(productError.message, 500);

  const { data: row, error: insertError } = await admin
    .from("member_subscriptions")
    .insert({
      area_id: context.area.id,
      plan_id: context.plan.id,
      product_id: productRowId,
      user_id: input.userId,
      creator_id: context.area.creatorId,
      interval: input.interval,
      amount_cents: priceCents,
      checkout_method: method,
      abacate_customer_id: customerId,
      status: "pendente",
    })
    .select("id")
    .single();
  if (insertError) {
    if (insertError.code === "23505") {
      throw new MemberAreaApiError("Já existe uma assinatura em andamento. Tente de novo.", 409);
    }
    throw new MemberAreaApiError(insertError.message, 500);
  }
  const subscriptionId = row.id as string;

  try {
    const checkout = await gateway.createSubscriptionCheckout({
      // Repetir o mesmo externalId devolve o mesmo checkout: retry seguro.
      externalId: subscriptionId,
      customerId,
      productId: product.abacate_product_id as string,
      ...subscriptionCheckoutOptions(method),
      completionUrl: `${input.origin}${subscriptionReturnPath(context.creatorSlug, subscriptionId)}`,
      returnUrl: `${input.origin}/@${context.creatorSlug}/membros`,
      metadata: { memberSubscriptionId: subscriptionId },
    });

    const expiresAt = new Date(Date.now() + CHECKOUT_REUSE_HOURS * 60 * 60 * 1000);
    const { data: saved, error: updateError } = await admin
      .from("member_subscriptions")
      .update({
        abacate_checkout_id: checkout.id,
        checkout_url: checkout.url,
        checkout_expires_at: expiresAt.toISOString(),
      })
      .eq("id", subscriptionId)
      .eq("status", "pendente")
      .select("id");
    if (updateError) throw new MemberAreaApiError(updateError.message, 500);
    if ((saved ?? []).length === 0) {
      // Foi substituída por outra tentativa enquanto o checkout era criado:
      // este link não pode ficar pagável.
      await gateway.deleteSubscriptionCheckout(checkout.id).catch((err) => {
        console.error("[assinatura] não apagou o checkout substituído:", err);
      });
      throw new MemberAreaApiError("Esta tentativa foi substituída. Tente de novo.", 409);
    }

    return { subscriptionId, checkoutUrl: checkout.url };
  } catch (err) {
    // Sem checkout, a linha pendente só bloquearia uma nova tentativa.
    await admin
      .from("member_subscriptions")
      .update({ status: "expirada" })
      .eq("id", subscriptionId)
      .eq("status", "pendente");
    if (err instanceof MemberAreaApiError) throw err;
    console.error("[assinatura] falha ao criar o checkout:", err);
    throw new MemberAreaApiError(
      "Não foi possível abrir o pagamento agora. Tente de novo em instantes.",
      502
    );
  }
}
