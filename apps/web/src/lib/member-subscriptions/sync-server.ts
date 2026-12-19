import "server-only";

import { memberAreaHomePath } from "@vippin/core/domain/member-area";
import { formatBRL } from "@vippin/core/domain/money";
import {
  REFUND_WINDOW_DAYS,
  activeUntilFromPeriodEnd,
  addBillingInterval,
  SUBSCRIPTION_CANCEL_CAUSE_LABELS,
  addDays,
  cancellationReversal,
  paymentFailedNotice,
  cancelCauseActor,
  cancelCauseEndsAccessNow,
  fundsAvailableAt,
  gracePeriodEnd,
  parseCancelledDueTo,
} from "@vippin/core/domain/member-subscription";
import type { BillingInterval, MemberSubscriptionStatus } from "@vippin/core/models/member-subscription";
import type {
  ProviderSubscription,
  SubscriptionEvent,
} from "@vippin/core/payments/subscription-gateway";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { getSubscriptionGateway } from "@vippin/supabase/factories/payment-factory";
import { createNotification } from "@/lib/notifications/dispatch";
import type { SubscriptionCheckoutChargeEvent } from "@vippin/supabase/infrastructure/abacatepay/abacatepay-webhook";
import { reverseSubscriptionCharge } from "./charge-reversal-server";
import { PLATFORM_FEE_RATE } from "@/lib/payments/platform-fee";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pagamento aprovado (cartão) ou pago (Pix). */
const PAID_PAYMENT_STATUSES = new Set(["APPROVED", "PAID"]);

export function subscriptionCustomerFields(
  provider: Pick<ProviderSubscription, "id" | "customerId">,
  event?: Pick<SubscriptionEvent, "subscriptionId" | "customerId">
) {
  const customerId = provider.customerId?.trim() ||
    (event?.subscriptionId === provider.id ? event.customerId?.trim() : undefined);
  return customerId ? { abacate_customer_id: customerId } : {};
}

export type SubscriptionRow = {
  id: string;
  membership_id: string | null;
  area_id: string;
  plan_id: string;
  user_id: string;
  creator_id: string;
  checkout_method: "card" | "pix";
  interval: BillingInterval;
  amount_cents: number;
  status: MemberSubscriptionStatus;
  abacate_subscription_id: string | null;
  abacate_checkout_id: string | null;
  current_period_end: string | null;
  cancel_reason: string | null;
  canceled_by: string | null;
  /** Dias já pagos de uma assinatura anterior, somados ao acesso desta. */
  carried_over_seconds: number;
};

/** Fim do acesso para um fim de período pago, somando os dias trazidos. */
export function withCarryOver(row: Pick<SubscriptionRow, "carried_over_seconds">, periodEnd: Date): Date {
  return new Date(periodEnd.getTime() + (row.carried_over_seconds ?? 0) * 1000);
}

export const SUBSCRIPTION_ROW_COLUMNS =
  "id, membership_id, area_id, plan_id, user_id, creator_id, checkout_method, interval, amount_cents, status, abacate_subscription_id, abacate_checkout_id, current_period_end, cancel_reason, canceled_by, carried_over_seconds";

/**
 * Marca do checkout pendente que o criador encerrou (remover, acesso manual,
 * área fora do ar). Se ele for pago mesmo assim, não ativa.
 */
export const CREATOR_CLOSED_CHECKOUT_PREFIX = "Encerrado pelo criador:";

/**
 * Falha de cobrança com o período pago ainda tão longe é de um ciclo que já
 * renovou (evento fora de ordem): a renovação acontece perto do fim do período
 * (no Pix, 3 dias antes), e nenhum ciclo tem menos de 28 dias.
 */
const STALE_FAILURE_MARGIN_MS = 10 * 24 * 60 * 60 * 1000;

const DATE_PT: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
};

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
    .select(SUBSCRIPTION_ROW_COLUMNS)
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

export async function areaInfo(areaId: string) {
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
  /** Quando a linha da assinatura mudou nesta sincronização. */
  transitionAt: Date,
  attempt = 0
): Promise<string | null> {
  const admin = createSupabaseAdminClient();
  const { data: existing, error } = await admin
    .from("memberships")
    .select("id, source, status, active_until, canceled_at, plan_id")
    .eq("area_id", row.area_id)
    .eq("user_id", row.user_id)
    .maybeSingle();
  if (error) throw new Error(error.message);

  // Cancelada depois que esta sincronização começou (o criador removeu o
  // membro no meio do caminho): não desfaz. Uma remoção antiga, de antes de
  // a pessoa assinar de novo, segue sendo substituída.
  if (
    existing?.status === "cancelada" &&
    existing.canceled_at &&
    new Date(existing.canceled_at).getTime() >= transitionAt.getTime()
  ) {
    return existing.id as string;
  }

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
      return upsertSubscriptionMembership(row, activeUntil, transitionAt, 1);
    }
    if (insertError) throw new Error(insertError.message);
    return data.id as string;
  }

  const manualStillActive =
    existing.source === "manual" &&
    (existing.status === "ativa") &&
    (!existing.active_until || new Date(existing.active_until).getTime() > Date.now());
  if (manualStillActive) return existing.id as string;

  // Nunca encurta o acesso: um evento atrasado não volta o prazo. Só vale
  // para um acesso que ainda está de pé e no mesmo plano: o prazo de uma
  // membership encerrada (reembolso, contestação, remoção) ou de outro plano
  // não passa para esta assinatura.
  const currentUntil = existing.active_until ? new Date(existing.active_until) : null;
  const until =
    existing.source === "subscription" &&
    (existing.status === "ativa" || existing.status === "inadimplente") &&
    existing.plan_id === row.plan_id &&
    currentUntil &&
    currentUntil > activeUntil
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
  const method = payment.method ?? row.checkout_method;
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
        payment_method: method,
        amount_cents: payment.amountCents,
        gateway_fee_cents: split.gatewayFeeCents,
        platform_fee_cents: split.platformFeeCents,
        creator_net_cents: split.creatorNetCents,
        period_start: start && end && end > start ? start.toISOString() : null,
        period_end: start && end && end > start ? end.toISOString() : null,
        paid_at: paidAt.toISOString(),
        // Cartão: D+30 (que já cobre o arrependimento). Pix: só o arrependimento.
        funds_available_at: (method === "card"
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
 * Retém o repasse de uma cobrança que não virou acesso (o reembolso é
 * manual): o criador não saca esse valor no D+30.
 */
async function holdChargeOfPayment(
  paymentId: string | undefined,
  reason: "not_activated" | "amount_mismatch" | "charged_after_cancel"
): Promise<void> {
  if (!paymentId) return;
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("membership_charges")
    .update({ transfer_status: "held", hold_reason: reason })
    .eq("abacate_payment_id", paymentId)
    .in("transfer_status", ["pending", "failed"]);
  if (error) throw new Error(error.message);
}

/**
 * Dias já pagos da assinatura anterior (cancelada) que ainda não foram
 * usados, em segundos. Vem do período pago dela (mais o que ela mesma já
 * tinha trazido), nunca da carência de quem estava em atraso, e só se a
 * membership ainda está ativa por assinatura (reembolso e disputa cortam).
 */
async function paidDaysToCarry(row: SubscriptionRow): Promise<number> {
  const admin = createSupabaseAdminClient();
  const { data: membership, error: membershipError } = await admin
    .from("memberships")
    .select("source, status, active_until")
    .eq("area_id", row.area_id)
    .eq("user_id", row.user_id)
    .maybeSingle();
  if (membershipError) throw new Error(membershipError.message);
  if (membership?.source !== "subscription" || membership.status !== "ativa" || !membership.active_until) {
    return 0;
  }
  const { data: previous, error } = await admin
    .from("member_subscriptions")
    .select("current_period_end, carried_over_seconds, plan_id")
    .eq("area_id", row.area_id)
    .eq("user_id", row.user_id)
    .neq("id", row.id)
    .eq("status", "cancelada")
    .not("abacate_subscription_id", "is", null)
    .not("current_period_end", "is", null)
    .order("canceled_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!previous) return 0;
  // Dias pagos valem só para o mesmo plano (mensal ↔ anual, D18).
  if (previous.plan_id !== row.plan_id) return 0;
  const paidEnd = withCarryOver(
    { carried_over_seconds: (previous.carried_over_seconds as number) ?? 0 },
    new Date(previous.current_period_end as string)
  ).getTime();
  // Nunca além do acesso que a pessoa tem hoje.
  const until = Math.min(paidEnd, new Date(membership.active_until).getTime());
  const remainingMs = until - Date.now();
  return remainingMs > 0 ? Math.floor(remainingMs / 1000) : 0;
}

/**
 * Uma assinatura foi reembolsada ou contestada: o que ela pagou deixa de
 * valer, mas o que as outras assinaturas da pessoa pagaram continua. Zera os
 * dias trazidos das assinaturas seguintes (vieram desta, ou passaram por
 * ela) e recalcula o acesso pelo maior período pago entre as outras que não
 * foram reembolsadas nem contestadas. Sem nenhum, o acesso acaba agora.
 */
async function recomputeAccessAfterReversal(row: SubscriptionRow): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { data: others, error } = await admin
    .from("member_subscriptions")
    .select("id, status, canceled_by, current_period_end, carried_over_seconds, created_at")
    .eq("area_id", row.area_id)
    .eq("user_id", row.user_id)
    .neq("id", row.id)
    .in("status", ["ativa", "inadimplente", "cancelada"]);
  if (error) throw new Error(error.message);

  // O criador removeu o membro em algum momento: nada assinado antes disso
  // volta a valer (senão assinar barato e pedir o reembolso recuperaria o
  // acesso cortado).
  const { data: cut, error: cutError } = await admin
    .from("memberships")
    .select("access_cut_at")
    .eq("area_id", row.area_id)
    .eq("user_id", row.user_id)
    .maybeSingle();
  if (cutError) throw new Error(cutError.message);
  const cutAt = cut?.access_cut_at ? new Date(cut.access_cut_at as string).getTime() : null;

  // Os dias trazidos saem só das assinaturas que nasceram durante o período
  // pago da reembolsada (vieram dela); os de outras origens continuam.
  const { data: reversed, error: reversedError } = await admin
    .from("member_subscriptions")
    .select("created_at, current_period_end, carried_over_seconds")
    .eq("id", row.id)
    .single();
  if (reversedError) throw new Error(reversedError.message);
  const reversedStart = new Date(reversed.created_at as string).getTime();
  const reversedEnd = reversed.current_period_end
    ? withCarryOver(
        { carried_over_seconds: (reversed.carried_over_seconds as number) ?? 0 },
        new Date(reversed.current_period_end as string)
      ).getTime()
    : reversedStart;
  // Em cadeia (A → B → C): cada assinatura que perde os dias estende a
  // janela até o fim do período dela, porque os dias de A seguiram adiante.
  const carried: NonNullable<typeof others> = [];
  let windowEnd = reversedEnd;
  const byCreation = [...(others ?? [])].sort(
    (a, b) => new Date(a.created_at as string).getTime() - new Date(b.created_at as string).getTime()
  );
  for (const other of byCreation) {
    const createdAt = new Date(other.created_at as string).getTime();
    const carry = (other.carried_over_seconds as number) ?? 0;
    if (carry <= 0 || createdAt <= reversedStart || createdAt >= windowEnd) continue;
    if (other.current_period_end) {
      windowEnd = Math.max(
        windowEnd,
        withCarryOver({ carried_over_seconds: carry }, new Date(other.current_period_end as string)).getTime()
      );
    }
    carried.push(other);
  }
  for (const other of carried) other.carried_over_seconds = 0;
  if (carried.length > 0) {
    const { error: zeroError } = await admin
      .from("member_subscriptions")
      .update({ carried_over_seconds: 0 })
      .in("id", carried.map((other) => other.id as string));
    if (zeroError) throw new Error(zeroError.message);
    console.error("[assinatura] dias trazidos retirados (assinatura anterior reembolsada/contestada):", {
      reversedSubscriptionId: row.id,
      subscriptionIds: carried.map((other) => other.id),
    });
  }

  let best: { until: Date; status: string } | null = null;
  for (const other of others ?? []) {
    if (!other.current_period_end) continue;
    if (cutAt !== null && new Date(other.created_at as string).getTime() <= cutAt) continue;
    // Viva: a AbacatePay cobra por ela (a cobrança pode ainda não ter sido
    // registrada, se o webhook atrasou). Cancelada: só se a última cobrança
    // continua paga (não foi reembolsada nem contestada).
    if (other.status === "cancelada") {
      // Cancelada pelo membro, ou pelo criador ao tirar a área do ar (o
      // acesso pago seguiu até o fim do período), mantém o que foi pago. O
      // que o sistema cortou (duplicata, tentativas esgotadas) não volta, nem
      // o período de um membro removido (`access_cut_at` acima e a retenção
      // `member_removed` aqui).
      if (other.canceled_by !== "membro" && other.canceled_by !== "criador") continue;
      const { data: lastCharge, error: chargeError } = await admin
        .from("membership_charges")
        .select("status, hold_reason")
        .eq("subscription_id", other.id)
        .order("paid_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (chargeError) throw new Error(chargeError.message);
      if (!lastCharge || lastCharge.status !== "paid") continue;
      if (lastCharge.hold_reason === "member_removed") continue;
    }
    const paidEnd = withCarryOver(
      { carried_over_seconds: (other.carried_over_seconds as number) ?? 0 },
      new Date(other.current_period_end as string)
    );
    const until = other.status === "inadimplente" ? gracePeriodEnd(paidEnd) : paidEnd;
    if (!best || until > best.until) best = { until, status: other.status as string };
  }

  if (!best || best.until.getTime() <= Date.now()) {
    await endSubscriptionMembershipAccess(row, "now");
    return;
  }
  const { error: updateError } = await admin
    .from("memberships")
    .update({
      active_until: best.until.toISOString(),
      status: best.status === "inadimplente" ? "inadimplente" : "ativa",
    })
    .eq("area_id", row.area_id)
    .eq("user_id", row.user_id)
    .eq("source", "subscription")
    .in("status", ["ativa", "inadimplente"]);
  if (updateError) throw new Error(updateError.message);
}

/**
 * Sincroniza uma assinatura com a AbacatePay. Idempotente: relê o estado no
 * provedor (não confia no payload) e pode rodar várias vezes (webhook repetido,
 * polling da página de volta, cron). Trata pagamento (ativação e renovação),
 * falha de cobrança e cancelamento.
 */
export async function syncMemberSubscription(
  subscriptionId: string,
  event?: SubscriptionEvent,
  /** Releitura depois de a linha mudar no meio do caminho (uma vez só). */
  attempt = 0
): Promise<SyncResult> {
  const row = await loadRow(subscriptionId);
  if (!row) throw new Error("Assinatura não encontrada.");

  const gateway = getSubscriptionGateway();
  const provider = row.abacate_subscription_id
    ? await gateway.getSubscription({ id: row.abacate_subscription_id })
    : await gateway.getSubscription({ checkoutExternalId: row.id });

  const unchanged: SyncResult = { status: row.status, activated: false, chargeRecorded: false };
  if (!provider) return unchanged;
  if (provider.status === "cancelled") return applyCancellation(row, provider, event);
  if (provider.status !== "active") return unchanged;
  // Cancelada aqui não volta a valer por causa de um evento atrasado. Se a
  // AbacatePay ainda mostra ativa, o cancelamento lá não aconteceu (a função
  // morreu entre gravar e chamar a API): cancela de novo.
  if (row.status === "cancelada") return settleStrandedCancel(row, provider, event);
  if (event?.type === "payment_failed") return applyPaymentFailure(row, event);

  const providerPeriodEnd = provider.currentPeriodEnd
    ? activeUntilFromPeriodEnd(provider.currentPeriodEnd)
    : null;
  const paidEvent = event?.type === "completed" || event?.type === "renewed";

  // Valor diferente do contratado (troca de plano no portal ou no suporte):
  // não estende o acesso por um preço que não é o do plano. A cobrança, se
  // veio, é registrada (o dinheiro entrou) e a equipe confere.
  const paidAmount = paidEvent ? event?.payment?.amountCents : undefined;
  if (
    provider.amountCents !== row.amount_cents ||
    (paidAmount !== undefined && paidAmount < row.amount_cents)
  ) {
    const chargeRecorded = event ? await recordCharge(row, row.membership_id, event, provider) : false;
    await holdChargeOfPayment(event?.payment?.id, "amount_mismatch");
    console.error("[assinatura] ALERTA: valor da assinatura diferente do contratado; acesso não estendido e repasse retido:", {
      subscriptionId: row.id,
      expectedCents: row.amount_cents,
      providerCents: provider.amountCents,
      paidCents: paidAmount,
    });
    return { status: row.status, activated: false, chargeRecorded };
  }

  // Sem um pagamento no evento (polling, cron), assinatura em curso só muda se
  // a AbacatePay mostra um período novo: senão um inadimplente voltaria a
  // "ativa" sem ter pago.
  if (!paidEvent && (row.status === "ativa" || row.status === "inadimplente")) {
    const known = row.current_period_end ? new Date(row.current_period_end) : null;
    if (!providerPeriodEnd || (known && providerPeriodEnd <= known)) return unchanged;
    // O período novo da AbacatePay pode ser um ciclo ainda em tentativa (o
    // aviso de falha pode ter se perdido): sem cobrança registrada, nada
    // muda aqui; o alerta pede conferência e o evento com o pagamento resolve.
    const hasCharge = await warnIfRenewalWithoutCharge(row, known);
    if (!hasCharge) return unchanged;
  }

  const activeUntil = providerPeriodEnd ?? addBillingInterval(new Date(), row.interval);

  // Pagou um checkout que já tinha sido substituído (aba antiga, duas abas).
  // Resolve antes de mexer na membership: uma duplicata não pode estender o
  // acesso nem trocar o plano.
  if (row.status === "expirada") {
    const others = await findOtherLiveAttempts(row);
    const blocked = others.hasLiveSubscription
      ? "Assinatura duplicada"
      : await activationBlockedReason(row);
    if (blocked) {
      // Sem o evento não há o pagamento para registrar: espera o webhook.
      if (!event) return { status: row.status, activated: false, chargeRecorded: false };
      return settleUnwantedSubscription(row, provider, event, blocked);
    }
    await expireOtherPendingAttempts(others.pendingIds, others.pendingCheckoutIds);
  }

  const admin = createSupabaseAdminClient();
  const activatingNow = row.status === "pendente" || row.status === "expirada";
  // Assinou de novo antes de acabar o período que já tinha pago (cancelou e
  // voltou atrás, ou trocou mensal/anual): os dias que faltavam passam para
  // esta assinatura, para ninguém pagar duas vezes pelos mesmos dias. Só o
  // que foi pago (`ativa`), não a carência de quem está em atraso.
  let carriedOverSeconds = row.carried_over_seconds ?? 0;
  if (activatingNow) carriedOverSeconds = await paidDaysToCarry(row);
  const fields = {
    status: "ativa",
    ...(activatingNow ? { carried_over_seconds: carriedOverSeconds } : {}),
    abacate_subscription_id: provider.id,
    ...subscriptionCustomerFields(provider, event),
    current_period_end: activeUntil.toISOString(),
    ...(normalizeCard(event?.card) ?? {}),
  };

  // A linha muda primeiro, condicionada ao status que foi lido; a membership
  // só depois. Assim um cancelamento ou encerramento que aconteceu no meio
  // (o criador removeu o membro, tirou a área do ar) não é desfeito: a
  // transição falha e a releitura segue pelo caminho certo.
  // Só a primeira chamada que tira de pendente/expirada conta como ativação
  // (webhook e polling podem chegar juntos).
  const activating = row.status === "pendente" || row.status === "expirada";
  const transitionAt = new Date();
  const { data: updatedRows, error: transitionError } = await admin
    .from("member_subscriptions")
    .update(fields)
    .eq("id", row.id)
    .in("status", activating ? [row.status] : ["ativa", "inadimplente"])
    .select("id");
  if (transitionError) throw new Error(transitionError.message);
  if ((updatedRows ?? []).length === 0) {
    if (attempt === 0) return syncMemberSubscription(subscriptionId, event, 1);
    const current = await loadRow(subscriptionId);
    return { status: current?.status ?? row.status, activated: false, chargeRecorded: false };
  }
  const activated = activating;

  const membershipId = await upsertSubscriptionMembership(
    row,
    withCarryOver({ carried_over_seconds: carriedOverSeconds }, activeUntil),
    transitionAt
  );
  if (membershipId && membershipId !== row.membership_id) {
    const { error: linkError } = await admin
      .from("member_subscriptions")
      .update({ membership_id: membershipId })
      .eq("id", row.id);
    if (linkError) throw new Error(linkError.message);
  }

  const chargeRecorded = event ? await recordCharge(row, membershipId, event, provider) : false;

  if (activated || (chargeRecorded && event?.type === "renewed")) {
    const info = await areaInfo(row.area_id);
    const href = info.slug ? memberAreaHomePath(info.slug) : "/my-memberships";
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
        body: `Seu acesso vai até ${withCarryOver({ carried_over_seconds: carriedOverSeconds }, activeUntil).toLocaleDateString("pt-BR", DATE_PT)}.`,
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
 * Um checkout encerrado que não pode mais virar acesso, mesmo pago: o criador
 * encerrou a tentativa (removeu, deu acesso manual, tirou a área do ar), a
 * área está fora do ar ou a pessoa já tem acesso manual.
 */
async function activationBlockedReason(row: SubscriptionRow): Promise<string | null> {
  if (row.cancel_reason?.startsWith(CREATOR_CLOSED_CHECKOUT_PREFIX)) {
    return "Checkout encerrado pelo criador";
  }
  const admin = createSupabaseAdminClient();
  const { data: area, error } = await admin
    .from("member_areas")
    .select("status")
    .eq("id", row.area_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (area?.status !== "active") return "Área fora do ar";

  const { data: membership, error: membershipError } = await admin
    .from("memberships")
    .select("source, status, active_until, plan_id")
    .eq("area_id", row.area_id)
    .eq("user_id", row.user_id)
    .maybeSingle();
  if (membershipError) throw new Error(membershipError.message);
  if (
    membership?.source === "manual" &&
    membership.status === "ativa" &&
    (!membership.active_until || new Date(membership.active_until).getTime() > Date.now())
  ) {
    return "Membro já tem acesso manual";
  }
  // Aba antiga de outro plano paga enquanto o acesso pago de um plano corre:
  // o período pago não passa para outro plano (mesma regra do início).
  if (
    membership?.source === "subscription" &&
    (membership.status === "ativa" || membership.status === "inadimplente") &&
    membership.plan_id &&
    membership.plan_id !== row.plan_id &&
    membership.active_until &&
    new Date(membership.active_until).getTime() > Date.now()
  ) {
    return "Outro plano com acesso pago em curso";
  }
  return null;
}

/**
 * Assinatura paga que não pode valer (duplicada ou bloqueada, ver
 * `activationBlockedReason`): registra a cobrança (o dinheiro entrou),
 * cancela na AbacatePay para não cobrar de novo e deixa o alerta para o
 * reembolso manual.
 */
async function settleUnwantedSubscription(
  row: SubscriptionRow,
  provider: ProviderSubscription,
  event: SubscriptionEvent,
  why: string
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
  await holdChargeOfPayment(event.payment?.id, "not_activated");

  // O alerta sai antes do cancelamento: se algo falhar depois, o reenvio do
  // webhook já não acha a assinatura ativa e não passaria mais por aqui.
  console.error(
    "[assinatura] ALERTA: assinatura paga que não pode valer; cancelando e reembolsar manualmente:",
    { why, subscriptionId: row.id, abacateSubscriptionId: provider.id, paymentId: event.payment?.id }
  );
  await getSubscriptionGateway().cancelSubscription(provider.id);

  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("member_subscriptions")
    .update({
      status: "cancelada",
      canceled_at: new Date().toISOString(),
      canceled_by: "sistema",
      cancel_reason: `${why}: cancelada automaticamente; reembolso manual.`,
      abacate_subscription_id: provider.id,
      ...subscriptionCustomerFields(provider, event),
    })
    .eq("id", row.id)
    .eq("status", "expirada");
  if (error) throw new Error(error.message);

  return { status: "cancelada", activated: false, chargeRecorded };
}

/**
 * A AbacatePay mostra um período novo sem evento de pagamento. Devolve se há
 * cobrança registrada perto do fim do período conhecido; sem ela, alerta para
 * conferência (webhook perdido ou ciclo ainda em tentativa).
 */
async function warnIfRenewalWithoutCharge(
  row: SubscriptionRow,
  knownPeriodEnd: Date | null
): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  let query = admin
    .from("membership_charges")
    .select("id", { count: "exact", head: true })
    .eq("subscription_id", row.id);
  if (knownPeriodEnd) query = query.gte("paid_at", addDays(knownPeriodEnd, -5).toISOString());
  const { count, error } = await query;
  if (error) throw new Error(error.message);
  if (!count) {
    console.error("[assinatura] ALERTA: renovação sem cobrança registrada; conferir na AbacatePay:", {
      subscriptionId: row.id,
      abacateSubscriptionId: row.abacate_subscription_id,
    });
  }
  return !!count;
}

/**
 * Fim do acesso de uma membership de assinatura: na hora (`"now"`, reembolso
 * ou disputa) ou no fim do período pago. Membership manual (acesso dado pelo
 * criador) não é tocada, nem uma que já perdeu o acesso.
 */
export async function endSubscriptionMembershipAccess(
  row: Pick<SubscriptionRow, "area_id" | "user_id">,
  requestedUntil: Date | "now",
  /** Nunca encurta o acesso (cancelamento pelo membro: uma renovação paga no meio do caminho vale). */
  options: { neverShorten?: boolean } = {}
): Promise<Date | null> {
  const admin = createSupabaseAdminClient();
  const { data: membership, error } = await admin
    .from("memberships")
    .select("id, source, status, active_until")
    .eq("area_id", row.area_id)
    .eq("user_id", row.user_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!membership || membership.source !== "subscription") return null;
  if (membership.status !== "ativa" && membership.status !== "inadimplente") return null;

  const current = membership.active_until ? new Date(membership.active_until as string) : null;
  const until =
    requestedUntil !== "now" && options.neverShorten && current && current > requestedUntil
      ? current
      : requestedUntil;
  const now = new Date();
  const fields =
    until === "now"
      ? // O prazo vai junto: uma assinatura nova não herda o período cortado.
        { status: "cancelada", canceled_at: now.toISOString(), active_until: now.toISOString() }
      : until > now
        ? { status: "ativa", active_until: until.toISOString() }
        : { status: "expirada", active_until: until.toISOString() };
  const { error: updateError } = await admin
    .from("memberships")
    .update(fields)
    .eq("id", membership.id)
    .in("status", ["ativa", "inadimplente"]);
  if (updateError) throw new Error(updateError.message);
  return until === "now" ? now : until;
}

/**
 * Fim do período pago ao cancelar. Vale o que registramos a partir de
 * pagamentos (`current_period_end`): o período da AbacatePay pode ser um ciclo
 * que nunca foi pago (tentativas esgotadas). Só quando o próprio evento trouxe
 * um pagamento novo o período dela entra.
 */
function paidPeriodEnd(
  row: SubscriptionRow,
  provider: ProviderSubscription,
  includeProviderPeriod: boolean
): Date {
  const known = row.current_period_end ? new Date(row.current_period_end) : null;
  const fromProvider =
    includeProviderPeriod && provider.currentPeriodEnd
      ? activeUntilFromPeriodEnd(provider.currentPeriodEnd)
      : null;
  if (fromProvider && known) return fromProvider > known ? fromProvider : known;
  return fromProvider ?? known ?? new Date();
}

/**
 * `subscription.payment_failed`: a AbacatePay vai tentar de novo. A
 * assinatura e a membership ficam `inadimplente`, com acesso até o fim do
 * período mais a carência (D14), e o membro é avisado uma vez por ciclo.
 */
async function applyPaymentFailure(
  row: SubscriptionRow,
  event: SubscriptionEvent
): Promise<SyncResult> {
  const unchanged: SyncResult = { status: row.status, activated: false, chargeRecorded: false };
  if (row.status !== "ativa" && row.status !== "inadimplente") return unchanged;

  if (event.rejectCode) {
    console.warn("[assinatura] débito recusado", { rejectCode: event.rejectCode });
  }
  const periodEnd = row.current_period_end ? new Date(row.current_period_end) : null;
  if (periodEnd && periodEnd.getTime() - Date.now() > STALE_FAILURE_MARGIN_MS) {
    console.warn("[assinatura] falha de cobrança de um ciclo já renovado; ignorada:", event.eventId);
    return unchanged;
  }
  const graceUntil = gracePeriodEnd(periodEnd ? withCarryOver(row, periodEnd) : new Date());

  const admin = createSupabaseAdminClient();
  const { data: transitioned, error } = await admin
    .from("member_subscriptions")
    .update({ status: "inadimplente" })
    .eq("id", row.id)
    .eq("status", "ativa")
    .select("id");
  if (error) throw new Error(error.message);

  const { data: membership, error: membershipError } = await admin
    .from("memberships")
    .select("id, source, status, active_until")
    .eq("area_id", row.area_id)
    .eq("user_id", row.user_id)
    .maybeSingle();
  if (membershipError) throw new Error(membershipError.message);
  if (
    membership &&
    membership.source === "subscription" &&
    (membership.status === "ativa" || membership.status === "inadimplente")
  ) {
    const current = membership.active_until ? new Date(membership.active_until) : null;
    const until = current && current > graceUntil ? current : graceUntil;
    const { error: updateError } = await admin
      .from("memberships")
      .update({ status: "inadimplente", active_until: until.toISOString() })
      .eq("id", membership.id)
      .in("status", ["ativa", "inadimplente"]);
    if (updateError) throw new Error(updateError.message);
  }

  if ((transitioned ?? []).length > 0) {
    const info = await areaInfo(row.area_id);
    await createNotification({
      userId: row.user_id,
      type: "membership_payment_failed",
      title: `A cobrança de ${info.name} não passou`,
      body: paymentFailedNotice(
        event.payment?.method ?? row.checkout_method,
        graceUntil.toLocaleDateString("pt-BR", DATE_PT)
      ),
      href: "/my-memberships",
      metadata: { areaId: row.area_id, subscriptionId: row.id },
    });
  }
  return { status: "inadimplente", activated: false, chargeRecorded: false };
}

/**
 * A assinatura está cancelada na AbacatePay (evento `subscription.cancelled`,
 * ou a releitura do polling/cron). Grava quem cancelou e por quê e encerra o
 * acesso: na hora para reembolso, disputa ou conta encerrada; nos outros
 * casos, no fim do período pago (D13). Uma assinatura já cancelada por nós
 * (botão do membro ou do criador) só registra a cobrança que vier no evento.
 */
async function applyCancellation(
  row: SubscriptionRow,
  provider: ProviderSubscription,
  event?: SubscriptionEvent
): Promise<SyncResult> {
  const result = await applyCancellationToAccess(row, provider, event);
  // Reembolso e disputa marcam a cobrança e cancelam/travam o repasse. Por
  // último: se a cobrança ainda não foi registrada, o erro faz o webhook
  // voltar, e o acesso (idempotente) já foi resolvido.
  const cause = event ? parseCancelledDueTo(event.cancelledDueTo) : "unknown";
  // Texto de cancelamento que não reconhecemos: pode ser um reembolso ou uma
  // contestação num formato novo. O acesso segue até o fim do período, então
  // a equipe confere antes do repasse (D+30).
  if (event && cause === "unknown") {
    console.error(
      "[assinatura] ALERTA: cancelamento com motivo não reconhecido; conferir na AbacatePay se foi reembolso/contestação antes do repasse:",
      { subscriptionId: row.id, cancelledDueTo: event.cancelledDueTo }
    );
  }
  const reversal = cancellationReversal(cause);
  if (reversal) {
    await reverseSubscriptionCharge(row.id, reversal, event?.payment?.id);
  }
  return result;
}

async function applyCancellationToAccess(
  row: SubscriptionRow,
  provider: ProviderSubscription,
  event?: SubscriptionEvent
): Promise<SyncResult> {
  // Um pagamento que veio junto (ex.: renovou e cancelou logo depois) entra.
  const chargeRecorded = event ? await recordCharge(row, row.membership_id, event, provider) : false;
  const cause = event ? parseCancelledDueTo(event.cancelledDueTo) : "unknown";
  if (row.status !== "ativa" && row.status !== "inadimplente") {
    // Já cancelada por nós (o membro manteve o acesso até o fim do período) e
    // depois reembolsada ou contestada: o acesso acaba agora. Só para a
    // assinatura que sustenta a membership (uma duplicada nunca é ligada a
    // ela, então o reembolso dela não corta o acesso da original).
    // A membership é a mesma se a pessoa assinou de novo depois: com outra
    // assinatura viva pagando por ela, o reembolso da antiga não corta nada.
    if (row.status === "cancelada" && row.membership_id && cancelCauseEndsAccessNow(cause)) {
      // O que outras assinaturas da pessoa pagaram continua valendo.
      await recomputeAccessAfterReversal(row);
    }
    // Renovação cobrada pouco antes do cancelamento e processada depois dele.
    if (row.status === "cancelada" && chargeRecorded && !cancelCauseEndsAccessNow(cause)) {
      await settleChargeAfterOurCancel(row, provider, event);
    }
    return { status: row.status, activated: false, chargeRecorded };
  }

  const periodEnd = paidPeriodEnd(row, provider, chargeRecorded && cause !== "max_retries");
  const reason = (event?.cancelledDueTo?.trim() || SUBSCRIPTION_CANCEL_CAUSE_LABELS[cause]).slice(0, 500);

  const admin = createSupabaseAdminClient();
  const { data: transitioned, error } = await admin
    .from("member_subscriptions")
    .update({
      status: "cancelada",
      canceled_at: (event?.canceledAt ?? new Date()).toISOString(),
      canceled_by: cancelCauseActor(cause),
      cancel_reason: reason,
      current_period_end: periodEnd.toISOString(),
    })
    .eq("id", row.id)
    .in("status", ["ativa", "inadimplente"])
    .select("id");
  if (error) throw new Error(error.message);
  if ((transitioned ?? []).length === 0) {
    return { status: "cancelada", activated: false, chargeRecorded };
  }

  const endsNow = cancelCauseEndsAccessNow(cause);
  // Os dias trazidos de uma assinatura anterior já estavam pagos: valem aqui.
  const accessEnd = withCarryOver(row, periodEnd);
  if (endsNow) await recomputeAccessAfterReversal(row);
  else await endSubscriptionMembershipAccess(row, accessEnd);

  const info = await areaInfo(row.area_id);
  const accessText = endsNow || accessEnd <= new Date()
    ? "Seu acesso foi encerrado."
    : `Seu acesso continua até ${accessEnd.toLocaleDateString("pt-BR", DATE_PT)}.`;
  await createNotification({
    userId: row.user_id,
    type: "membership_canceled",
    title: `Assinatura cancelada: ${info.name}`,
    body: `${SUBSCRIPTION_CANCEL_CAUSE_LABELS[cause]}. Não haverá novas cobranças. ${accessText}`,
    href: "/my-memberships",
    metadata: { areaId: row.area_id, subscriptionId: row.id, cause },
  });
  if (cancelCauseActor(cause) === "membro") {
    await createNotification({
      userId: row.creator_id,
      type: "creator_subscriber_canceled",
      title: "Um assinante cancelou",
      body: `Alguém cancelou a assinatura de ${info.name}.`,
      href: "/painel/membros",
      metadata: { areaId: row.area_id, subscriptionId: row.id, cause },
    });
  }
  // 07d: reembolso e disputa também marcam a cobrança e travam o repasse.
  return { status: "cancelada", activated: false, chargeRecorded };
}

/**
 * Cancelada na Vippin, mas ativa na AbacatePay: o membro seguiria cobrado
 * sem acesso. Cancela lá de novo; um pagamento que veio no evento é
 * registrado com o repasse retido (reembolso manual) e sai o ALERTA.
 */
async function settleStrandedCancel(
  row: SubscriptionRow,
  provider: ProviderSubscription,
  event: SubscriptionEvent | undefined
): Promise<SyncResult> {
  const chargeRecorded = event ? await recordCharge(row, row.membership_id, event, provider) : false;
  await holdChargeOfPayment(event?.payment?.id, "charged_after_cancel");
  console.error("[assinatura] ALERTA: cancelada na Vippin e ainda ativa na AbacatePay; cancelando de novo:", {
    subscriptionId: row.id,
    abacateSubscriptionId: provider.id,
    paymentId: event?.payment?.id,
  });
  await getSubscriptionGateway().cancelSubscription(provider.id);
  return { status: "cancelada", activated: false, chargeRecorded };
}

/**
 * Uma cobrança entrou numa assinatura que nós já tínhamos cancelado (a
 * renovação saiu pouco antes, o evento chegou depois). Se foi o membro que
 * cancelou, ele pagou o período novo: o acesso vai até o fim dele. Se foi o
 * criador ou o sistema (removido, acesso manual, área fora do ar), o acesso
 * não volta e o valor precisa de reembolso manual.
 */
async function settleChargeAfterOurCancel(
  row: SubscriptionRow,
  provider: ProviderSubscription,
  event: SubscriptionEvent | undefined
): Promise<void> {
  const providerEnd = provider.currentPeriodEnd
    ? activeUntilFromPeriodEnd(provider.currentPeriodEnd)
    : null;
  const known = row.current_period_end ? new Date(row.current_period_end) : null;
  if (row.canceled_by === "membro" && row.membership_id && providerEnd && (!known || providerEnd > known)) {
    if (!(await findOtherLiveAttempts(row)).hasLiveSubscription) {
      const admin = createSupabaseAdminClient();
      const { data: membership, error } = await admin
        .from("memberships")
        .select("id, source, status")
        .eq("id", row.membership_id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (membership?.source === "subscription" && membership.status !== "cancelada") {
        const { error: updateError } = await admin
          .from("memberships")
          // Os dias trazidos de antes continuam valendo.
          .update({ status: "ativa", active_until: withCarryOver(row, providerEnd).toISOString() })
          .eq("id", membership.id)
          .eq("source", "subscription")
          .neq("status", "cancelada");
        if (updateError) throw new Error(updateError.message);
      }
    }
    const admin = createSupabaseAdminClient();
    const { error: rowError } = await admin
      .from("member_subscriptions")
      .update({ current_period_end: providerEnd.toISOString() })
      .eq("id", row.id);
    if (rowError) throw new Error(rowError.message);
    return;
  }
  if (row.canceled_by !== "membro") {
    // O criador ou o sistema cortou o acesso: o repasse dessa cobrança não sai.
    await holdChargeOfPayment(event?.payment?.id, "charged_after_cancel");
    console.error(
      "[assinatura] ALERTA: cobrança depois do cancelamento pela Vippin; repasse retido, reembolsar manualmente:",
      { subscriptionId: row.id, canceledBy: row.canceled_by, paymentId: event?.payment?.id }
    );
  }
}

/**
 * `checkout.refunded` / `disputed` / `lost` de uma cobrança de assinatura:
 * marca a cobrança (repasse cancelado ou travado). O reembolso de uma
 * assinatura já cancelada também corta o acesso, a não ser que outra
 * assinatura da pessoa sustente a membership. A disputa de uma assinatura
 * viva corta pelo `subscription.cancelled` (`dispute_opened`); a de uma já
 * cancelada só chega aqui, então corta aqui também.
 */
export async function handleSubscriptionChargeEvent(
  event: SubscriptionCheckoutChargeEvent
): Promise<void> {
  const admin = createSupabaseAdminClient();
  const candidates = [
    event.checkoutExternalId,
    typeof event.metadata.memberSubscriptionId === "string" ? event.metadata.memberSubscriptionId : undefined,
  ].filter((value): value is string => !!value && UUID.test(value));
  let row: SubscriptionRow | null = null;
  for (const id of candidates) {
    row = await loadRow(id);
    if (row) break;
  }
  if (!row && event.checkoutId) {
    const { data, error } = await admin
      .from("member_subscriptions")
      .select(SUBSCRIPTION_ROW_COLUMNS)
      .eq("abacate_checkout_id", event.checkoutId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    row = (data as SubscriptionRow | null) ?? null;
  }
  // Todo checkout que criamos é de uma assinatura nossa: um reembolso ou uma
  // disputa sem dono é um formato que não reconhecemos, nunca tráfego normal.
  if (!row) {
    console.error(
      "[assinatura] ALERTA: reembolso/contestação de assinatura sem dono; conferir na AbacatePay e travar o repasse se for nosso:",
      { eventId: event.eventId, kind: event.kind, checkoutId: event.checkoutId, paymentId: event.paymentId }
    );
    return;
  }

  const changed = await reverseSubscriptionCharge(row.id, event.kind, event.paymentId);
  // Só corta o acesso de assinatura já encerrada (o reembolso pelo portal
  // cancela a assinatura). Um estorno avulso pela equipe numa assinatura que
  // segue cobrando não tira o acesso: isso fica com a equipe/criador.
  // Contestação no cartão de quem já cancelou: sem isso o membro teria o
  // dinheiro de volta e o acesso até o fim do período.
  if (changed && row.status === "cancelada" && row.membership_id) {
    // O que outras assinaturas da pessoa pagaram continua valendo.
    await recomputeAccessAfterReversal(row);
  }
}

/** Webhook `subscription.*`. `plan_changed` e `trial_started` não são usados no v1. */
export async function handleSubscriptionEvent(event: SubscriptionEvent): Promise<void> {
  if (event.type === "plan_changed") {
    // Troca de plano não existe no v1: o sync recusa estender o acesso se o
    // valor mudou; aqui só avisa a equipe.
    console.error("[assinatura] ALERTA: plano trocado na AbacatePay (não suportado); conferir:", event.subscriptionId);
    return;
  }
  if (event.type === "trial_started") {
    console.warn("[assinatura] evento não tratado:", event.type, event.subscriptionId);
    return;
  }
  const id = await findSubscriptionIdForEvent(event);
  // Assinatura que não é nossa (ex.: criada no painel da AbacatePay).
  if (!id) return;
  await syncMemberSubscription(id, event);
}
