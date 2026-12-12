import "server-only";

import { communityPath } from "@vippin/core/domain/community";
import { formatBRL } from "@vippin/core/domain/money";
import {
  REFUND_WINDOW_DAYS,
  activeUntilFromPeriodEnd,
  addBillingInterval,
  addDays,
  fundsAvailableAt,
} from "@vippin/core/domain/member-subscription";
import type { BillingInterval, MemberSubscriptionStatus } from "@vippin/core/models/member-subscription";
import type {
  ProviderSubscription,
  SubscriptionEvent,
} from "@vippin/core/payments/subscription-gateway";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { getSubscriptionGateway } from "@vippin/supabase/factories/payment-factory";
import { createNotification } from "@/lib/notifications/dispatch";
import { PLATFORM_FEE_RATE } from "@/lib/payments/platform-fee";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pagamento aprovado (cartão) ou pago (Pix). */
const PAID_PAYMENT_STATUSES = new Set(["APPROVED", "PAID"]);

type SubscriptionRow = {
  id: string;
  membership_id: string | null;
  area_id: string;
  plan_id: string;
  user_id: string;
  creator_id: string;
  interval: BillingInterval;
  amount_cents: number;
  status: MemberSubscriptionStatus;
  abacate_subscription_id: string | null;
};

const ROW_COLUMNS =
  "id, membership_id, area_id, plan_id, user_id, creator_id, interval, amount_cents, status, abacate_subscription_id";

export interface SyncResult {
  status: MemberSubscriptionStatus;
  /** Esta chamada ativou a assinatura (1º pagamento). */
  activated: boolean;
  /** Esta chamada registrou uma cobrança nova. */
  chargeRecorded: boolean;
}

/**
 * Taxas de uma cobrança: a da AbacatePay vem no pagamento (`platformFee`); a
 * da Vippin é a porcentagem de sempre sobre o que sobra.
 */
export function splitSubscriptionCharge(amountCents: number, gatewayFeeCents: number) {
  const gateway = Math.min(Math.max(0, gatewayFeeCents), amountCents);
  const platform = Math.round((amountCents - gateway) * PLATFORM_FEE_RATE);
  return {
    gatewayFeeCents: gateway,
    platformFeeCents: platform,
    creatorNetCents: amountCents - gateway - platform,
  };
}

/** Bandeira curta e só os 4 últimos dígitos (o CHECK do banco não pode barrar a ativação). */
export function normalizeCard(
  card: { lastFour: string; brand: string } | undefined
): { card_brand: string; card_last_four: string } | null {
  if (!card) return null;
  const lastFour = /(\d{4})$/.exec(card.lastFour.trim())?.[1];
  const brand = card.brand.trim().slice(0, 30);
  if (!lastFour || !brand) return null;
  return { card_brand: brand, card_last_four: lastFour };
}

/** Data sem hora da AbacatePay (`"2026-12-12"`) como início do dia em São Paulo. */
function periodStart(date: string | undefined): Date | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return new Date(`${date}T00:00:00.000-03:00`);
}

async function loadRow(id: string): Promise<SubscriptionRow | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("member_subscriptions")
    .select(ROW_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as SubscriptionRow | null) ?? null;
}

/** Acha a nossa assinatura de um evento (externalId do checkout, metadata ou subs_). */
export async function findSubscriptionIdForEvent(event: SubscriptionEvent): Promise<string | null> {
  const candidates = [
    event.checkoutExternalId,
    typeof event.metadata.memberSubscriptionId === "string"
      ? event.metadata.memberSubscriptionId
      : undefined,
  ].filter((value): value is string => !!value && UUID.test(value));

  const admin = createSupabaseAdminClient();
  for (const id of candidates) {
    const { data, error } = await admin.from("member_subscriptions").select("id").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return data.id as string;
  }

  const { data, error } = await admin
    .from("member_subscriptions")
    .select("id")
    .eq("abacate_subscription_id", event.subscriptionId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.id as string | undefined) ?? null;
}

async function areaInfo(areaId: string) {
  const admin = createSupabaseAdminClient();
  const { data: area } = await admin
    .from("member_areas")
    .select("name, creator_id")
    .eq("id", areaId)
    .maybeSingle();
  const { data: creator } = area
    ? await admin.from("profiles").select("slug").eq("id", area.creator_id).maybeSingle()
    : { data: null };
  return { name: (area?.name as string | undefined) ?? "Área de membros", slug: (creator?.slug as string | undefined) ?? null };
}

/**
 * Cria ou atualiza a membership de uma assinatura paga e devolve o id. Uma
 * membership manual ainda ativa não é tocada (o criador deu o acesso; ver
 * plano 07c) — nesse caso devolve null.
 */
async function upsertSubscriptionMembership(
  row: SubscriptionRow,
  activeUntil: Date,
  attempt = 0
): Promise<string | null> {
  const admin = createSupabaseAdminClient();
  const { data: existing, error } = await admin
    .from("memberships")
    .select("id, source, status, active_until")
    .eq("area_id", row.area_id)
    .eq("user_id", row.user_id)
    .maybeSingle();
  if (error) throw new Error(error.message);

  const fields = {
    plan_id: row.plan_id,
    status: "ativa",
    active_until: activeUntil.toISOString(),
    source: "subscription",
    canceled_at: null,
  };

  if (!existing) {
    const { data, error: insertError } = await admin
      .from("memberships")
      .insert({ area_id: row.area_id, user_id: row.user_id, ...fields })
      .select("id")
      .single();
    // Outra sincronização (webhook e polling juntos) criou primeiro: atualiza.
    if (insertError?.code === "23505" && attempt === 0) {
      return upsertSubscriptionMembership(row, activeUntil, 1);
    }
    if (insertError) throw new Error(insertError.message);
    return data.id as string;
  }

  const manualStillActive =
    existing.source === "manual" &&
    (existing.status === "ativa") &&
    (!existing.active_until || new Date(existing.active_until).getTime() > Date.now());
  if (manualStillActive) return existing.id as string;

  // Nunca encurta o acesso: um evento atrasado não volta o prazo.
  const currentUntil = existing.active_until ? new Date(existing.active_until) : null;
  const until =
    existing.source === "subscription" && currentUntil && currentUntil > activeUntil
      ? currentUntil
      : activeUntil;

  const { error: updateError } = await admin
    .from("memberships")
    .update({ ...fields, active_until: until.toISOString() })
    .eq("id", existing.id);
  if (updateError) throw new Error(updateError.message);
  return existing.id as string;
}

async function recordCharge(
  row: SubscriptionRow,
  membershipId: string | null,
  event: SubscriptionEvent,
  provider: ProviderSubscription
): Promise<boolean> {
  const payment = event.payment;
  if (!payment || !PAID_PAYMENT_STATUSES.has(payment.status) || payment.amountCents <= 0) {
    return false;
  }
  const paidAt = payment.createdAt ?? new Date();
  if (payment.feeCents === undefined) {
    // Sem a taxa, a parte do criador sai maior que a real: precisa de conferência.
    console.error("[assinatura] pagamento sem platformFee; registrado com taxa zero:", payment.id);
  }
  const split = splitSubscriptionCharge(payment.amountCents, payment.feeCents ?? 0);
  const start = periodStart(provider.currentPeriodStart);
  const end = provider.currentPeriodEnd ? activeUntilFromPeriodEnd(provider.currentPeriodEnd) : null;

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("membership_charges")
    .upsert(
      {
        subscription_id: row.id,
        membership_id: membershipId,
        area_id: row.area_id,
        creator_id: row.creator_id,
        user_id: row.user_id,
        abacate_payment_id: payment.id,
        payment_method: payment.method,
        amount_cents: payment.amountCents,
        gateway_fee_cents: split.gatewayFeeCents,
        platform_fee_cents: split.platformFeeCents,
        creator_net_cents: split.creatorNetCents,
        period_start: start && end && end > start ? start.toISOString() : null,
        period_end: start && end && end > start ? end.toISOString() : null,
        paid_at: paidAt.toISOString(),
        // Cartão: D+30 (que já cobre o arrependimento). Pix: só o arrependimento.
        funds_available_at: (payment.method === "card"
          ? fundsAvailableAt(paidAt)
          : addDays(paidAt, REFUND_WINDOW_DAYS)
        ).toISOString(),
      },
      { onConflict: "abacate_payment_id", ignoreDuplicates: true }
    )
    .select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

/**
 * Sincroniza uma assinatura com a AbacatePay. Idempotente: relê o estado no
 * provedor (não confia no payload) e pode rodar várias vezes (webhook repetido,
 * polling da página de volta). Nesta entrega (07b) trata o pagamento:
 * ativação e renovação. Falha, cancelamento e portal ficam no 07c.
 */
export async function syncMemberSubscription(
  subscriptionId: string,
  event?: SubscriptionEvent
): Promise<SyncResult> {
  const row = await loadRow(subscriptionId);
  if (!row) throw new Error("Assinatura não encontrada.");

  const gateway = getSubscriptionGateway();
  const provider = row.abacate_subscription_id
    ? await gateway.getSubscription({ id: row.abacate_subscription_id })
    : await gateway.getSubscription({ checkoutExternalId: row.id });

  if (!provider || provider.status !== "active") {
    return { status: row.status, activated: false, chargeRecorded: false };
  }
  // Cancelada aqui (07c) não volta a valer por causa de um evento atrasado.
  if (row.status === "cancelada") {
    return { status: row.status, activated: false, chargeRecorded: false };
  }

  const activeUntil =
    (provider.currentPeriodEnd ? activeUntilFromPeriodEnd(provider.currentPeriodEnd) : null) ??
    addBillingInterval(new Date(), row.interval);

  // Pagou um checkout que já tinha sido substituído (aba antiga, duas abas).
  // Resolve antes de mexer na membership: uma duplicata não pode estender o
  // acesso nem trocar o plano.
  if (row.status === "expirada") {
    const others = await findOtherLiveAttempts(row);
    if (others.hasLiveSubscription) {
      // Sem o evento não há o pagamento para registrar: espera o webhook.
      if (!event) return { status: row.status, activated: false, chargeRecorded: false };
      return settleDuplicateSubscription(row, provider, event);
    }
    await expireOtherPendingAttempts(others.pendingIds, others.pendingCheckoutIds);
  }

  const membershipId = await upsertSubscriptionMembership(row, activeUntil);

  const admin = createSupabaseAdminClient();
  const fields = {
    status: "ativa",
    membership_id: membershipId,
    abacate_subscription_id: provider.id,
    abacate_customer_id: provider.customerId ?? null,
    current_period_end: activeUntil.toISOString(),
    ...(normalizeCard(event?.card) ?? {}),
  };

  // Transição atômica: só a primeira chamada que tira de pendente/expirada
  // conta como ativação (webhook e polling podem chegar juntos).
  const { data: transitioned, error: transitionError } = await admin
    .from("member_subscriptions")
    .update(fields)
    .eq("id", row.id)
    .in("status", ["pendente", "expirada"])
    .select("id");
  if (transitionError) throw new Error(transitionError.message);
  const activated = (transitioned ?? []).length > 0;

  if (!activated) {
    const { data: updated, error } = await admin
      .from("member_subscriptions")
      .update(fields)
      .eq("id", row.id)
      .in("status", ["ativa", "inadimplente"])
      .select("id");
    if (error) throw new Error(error.message);
    if ((updated ?? []).length === 0) {
      return { status: "cancelada", activated: false, chargeRecorded: false };
    }
  }

  const chargeRecorded = event ? await recordCharge(row, membershipId, event, provider) : false;

  if (activated || (chargeRecorded && event?.type === "renewed")) {
    const info = await areaInfo(row.area_id);
    const href = info.slug ? communityPath(info.slug) : "/my-memberships";
    if (activated) {
      await createNotification({
        userId: row.user_id,
        type: "membership_subscribed",
        title: `Assinatura confirmada: ${info.name}`,
        body: "Seu acesso à área de membros está liberado.",
        href,
        metadata: { areaId: row.area_id, subscriptionId: row.id },
      });
      await createNotification({
        userId: row.creator_id,
        type: "creator_new_subscriber",
        title: "Novo assinante",
        body: `Alguém assinou ${info.name} por ${formatBRL(row.amount_cents)} ${row.interval === "year" ? "por ano" : "por mês"}.`,
        href: "/painel/membros",
        metadata: { areaId: row.area_id, subscriptionId: row.id },
      });
    } else {
      await createNotification({
        userId: row.user_id,
        type: "membership_renewed",
        title: `Assinatura renovada: ${info.name}`,
        body: `Seu acesso vai até ${activeUntil.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`,
        href,
        metadata: { areaId: row.area_id, subscriptionId: row.id },
      });
    }
  }

  return { status: "ativa", activated, chargeRecorded };
}

/** Outras tentativas vivas da mesma pessoa e área (sem efeitos). */
async function findOtherLiveAttempts(row: SubscriptionRow): Promise<{
  hasLiveSubscription: boolean;
  pendingIds: string[];
  pendingCheckoutIds: string[];
}> {
  const admin = createSupabaseAdminClient();
  const { data: others, error } = await admin
    .from("member_subscriptions")
    .select("id, status, abacate_checkout_id")
    .eq("area_id", row.area_id)
    .eq("user_id", row.user_id)
    .neq("id", row.id)
    .in("status", ["pendente", "ativa", "inadimplente"]);
  if (error) throw new Error(error.message);

  const pending = (others ?? []).filter((other) => other.status === "pendente");
  return {
    hasLiveSubscription: (others ?? []).some((other) => other.status !== "pendente"),
    pendingIds: pending.map((other) => other.id as string),
    pendingCheckoutIds: pending
      .map((other) => other.abacate_checkout_id as string | null)
      .filter((id): id is string => !!id),
  };
}

/** Encerra as tentativas pendentes (e apaga os links) para esta poder ativar. */
async function expireOtherPendingAttempts(ids: string[], checkoutIds: string[]): Promise<void> {
  if (ids.length === 0) return;
  const gateway = getSubscriptionGateway();
  for (const checkoutId of checkoutIds) {
    await gateway
      .deleteSubscriptionCheckout(checkoutId)
      .catch((err) => console.error("[assinatura] não apagou o checkout pendente:", err));
  }
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("member_subscriptions")
    .update({ status: "expirada" })
    .in("id", ids)
    .eq("status", "pendente");
  if (error) throw new Error(error.message);
}

/**
 * Segunda assinatura paga da mesma pessoa e área: registra a cobrança (o
 * dinheiro entrou), cancela a duplicada na AbacatePay para não cobrar de novo
 * e deixa o alerta para o reembolso manual.
 */
async function settleDuplicateSubscription(
  row: SubscriptionRow,
  provider: ProviderSubscription,
  event: SubscriptionEvent
): Promise<SyncResult> {
  // A membership não muda: a cobrança só aponta para a que já existe.
  const admin0 = createSupabaseAdminClient();
  const { data: membership, error: membershipError } = await admin0
    .from("memberships")
    .select("id")
    .eq("area_id", row.area_id)
    .eq("user_id", row.user_id)
    .maybeSingle();
  if (membershipError) throw new Error(membershipError.message);
  const chargeRecorded = await recordCharge(row, (membership?.id as string | undefined) ?? null, event, provider);

  // O alerta sai antes do cancelamento: se algo falhar depois, o reenvio do
  // webhook já não acha a assinatura ativa e não passaria mais por aqui.
  console.error(
    "[assinatura] ALERTA: assinatura duplicada paga; cancelando e reembolsar manualmente:",
    { subscriptionId: row.id, abacateSubscriptionId: provider.id, paymentId: event.payment?.id }
  );
  await getSubscriptionGateway().cancelSubscription(provider.id);

  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("member_subscriptions")
    .update({
      status: "cancelada",
      canceled_at: new Date().toISOString(),
      canceled_by: "sistema",
      cancel_reason: "Assinatura duplicada: cancelada automaticamente; reembolso manual.",
      abacate_subscription_id: provider.id,
      abacate_customer_id: provider.customerId ?? null,
    })
    .eq("id", row.id)
    .eq("status", "expirada");
  if (error) throw new Error(error.message);

  return { status: "cancelada", activated: false, chargeRecorded };
}

/** Webhook `subscription.*`. Nesta entrega só pagamento (completed/renewed). */
export async function handleSubscriptionEvent(event: SubscriptionEvent): Promise<void> {
  if (event.type !== "completed" && event.type !== "renewed") return;
  const id = await findSubscriptionIdForEvent(event);
  // Assinatura que não é nossa (ex.: criada no painel da AbacatePay).
  if (!id) return;
  await syncMemberSubscription(id, event);
}
