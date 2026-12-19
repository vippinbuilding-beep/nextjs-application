import type { MyMembershipSubscription } from "../models/member-area";
import type { SubscriptionPaymentMethod } from "../payments/subscription-gateway";
import type {
  BillingInterval,
  MemberSubscriptionCanceledBy,
  MemberSubscriptionStatus,
} from "../models/member-subscription";

/**
 * Regras da assinatura da área de membros (plano 07 da issue #25). Sem
 * dependências: roda no cliente e no servidor.
 */

/**
 * Política de novas tentativas mandada no checkout (só a API aceita): 4
 * tentativas, a cada 2 dias. Sem ela a AbacatePay usa 3 tentativas, 1/dia.
 */
export const SUBSCRIPTION_RETRY_POLICY = { maxRetry: 4, retryEvery: 2 } as const;

/**
 * Dias além do fim do período em que o inadimplente ainda tem acesso (D14).
 * Cobre toda a janela de novas tentativas (4 × 2 dias) com folga de 2 dias:
 * a carência não acaba enquanto a AbacatePay ainda tenta cobrar, e o
 * cancelamento por tentativas esgotadas chega antes.
 */
export const RENEWAL_GRACE_DAYS =
  SUBSCRIPTION_RETRY_POLICY.maxRetry * SUBSCRIPTION_RETRY_POLICY.retryEvery + 2;

/** Direito de arrependimento (CDC): estorno total em até 7 dias. */
export const REFUND_WINDOW_DAYS = 7;

/** Prazo de recebimento do cartão na AbacatePay (vale para assinatura). */
export const CARD_SETTLEMENT_DAYS = 30;

/** Por quanto tempo reaproveitamos um checkout ainda não pago. */
export const CHECKOUT_REUSE_HOURS = 24;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Fuso usado pela AbacatePay nas datas sem hora (`"2027-01-12"`). */
const SAO_PAULO_OFFSET = "-03:00";

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * `currentPeriodEnd` vem só com a data (`"2027-01-12"`). O acesso vai até o
 * fim desse dia em São Paulo (o Brasil não tem horário de verão desde 2019).
 * Aceita também uma data com hora (ISO), que é usada como está.
 */
export function activeUntilFromPeriodEnd(periodEnd: string): Date | null {
  const trimmed = periodEnd.trim();
  const match = DATE_ONLY.exec(trimmed);
  const date = match
    ? new Date(`${match[1]}-${match[2]}-${match[3]}T23:59:59.999${SAO_PAULO_OFFSET}`)
    : new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Reserva para quando a API não trouxer o fim do período: soma 1 mês ou 1
 * ano de calendário. Dia que não existe no mês seguinte (31 → fevereiro) cai
 * no último dia do mês, como os ciclos de cobrança.
 */
export function addBillingInterval(from: Date, interval: BillingInterval): Date {
  const months = interval === "year" ? 12 : 1;
  const result = new Date(from.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)
  ).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY_MS);
}

/** Até quando o inadimplente mantém acesso: fim do período + carência. */
export function gracePeriodEnd(periodEnd: Date): Date {
  return addDays(periodEnd, RENEWAL_GRACE_DAYS);
}

/** Quando a cobrança entra no saldo do criador. */
export function fundsAvailableAt(paidAt: Date): Date {
  return addDays(paidAt, CARD_SETTLEMENT_DAYS);
}

/** Ainda dá para pedir o estorno do arrependimento? */
export function isWithinRefundWindow(paidAt: Date, now: Date = new Date()): boolean {
  return now.getTime() - paidAt.getTime() <= REFUND_WINDOW_DAYS * DAY_MS;
}

/**
 * `externalId` do produto da AbacatePay para um plano, intervalo e preço. O
 * preço faz parte: produto não muda de preço, então preço novo = produto novo
 * (e o `externalId` repetido é recusado pela AbacatePay).
 */
export function planProductExternalId(
  planId: string,
  interval: BillingInterval,
  priceCents: number
): string {
  return `vippin-plan:${planId}:${interval}:${priceCents}`;
}

/** Preço do plano no intervalo; null quando o plano não oferece o anual. */
export function planPriceForInterval(
  plan: { priceCents: number; annualPriceCents?: number | null },
  interval: BillingInterval
): number | null {
  if (interval === "month") return plan.priceCents;
  return plan.annualPriceCents ?? null;
}

/** Página para onde a AbacatePay devolve o membro depois do checkout. */
export function subscriptionReturnPath(creatorSlug: string, subscriptionId: string): string {
  return `/@${creatorSlug}/membros/assinatura/${subscriptionId}`;
}

export function isBillingInterval(value: unknown): value is BillingInterval {
  return value === "month" || value === "year";
}

/** Assinatura que ainda conta como "viva" (impede assinar de novo). */
export function isSubscriptionLive(status: MemberSubscriptionStatus): boolean {
  return status === "pendente" || status === "ativa" || status === "inadimplente";
}

export const MEMBER_SUBSCRIPTION_STATUS_LABELS: Record<MemberSubscriptionStatus, string> = {
  pendente: "Aguardando pagamento",
  ativa: "Ativa",
  inadimplente: "Pagamento em atraso",
  cancelada: "Cancelada",
  expirada: "Encerrada",
};

export const BILLING_INTERVAL_LABELS: Record<BillingInterval, string> = {
  month: "Mensal",
  year: "Anual",
};

/**
 * Motivo do cancelamento (`subscription.cancelled` → `cancelledDueTo`).
 * `null` = cancelada pela Vippin (API). Os textos do portal vêm com o motivo
 * do cliente depois de ":"; casamos pelo começo.
 */
export type SubscriptionCancelCause =
  | "merchant"
  | "customer_portal"
  | "customer_refund"
  | "max_retries"
  | "dispute"
  | "pix_authorization_refused"
  | "account_closed"
  | "unknown";

export function parseCancelledDueTo(cancelledDueTo: string | null | undefined): SubscriptionCancelCause {
  if (cancelledDueTo == null || cancelledDueTo.trim() === "") return "merchant";
  const value = cancelledDueTo.trim();
  if (value === "max_payment_retries_exceeded") return "max_retries";
  if (value === "dispute_opened") return "dispute";
  if (value === "pix_automatic_authorization_refused") return "pix_authorization_refused";
  if (value === "Conta encerrada") return "account_closed";
  if (value.startsWith("Cancelada pelo reembolso")) return "customer_refund";
  if (value.startsWith("Cancelada pelo cliente no portal")) return "customer_portal";
  return "unknown";
}

/** Causas que cortam o acesso na hora (o resto vai até o fim do período). */
export function cancelCauseEndsAccessNow(cause: SubscriptionCancelCause): boolean {
  return cause === "customer_refund" || cause === "dispute" || cause === "account_closed";
}

/**
 * Quem cancelou, para `member_subscriptions.canceled_by`. `merchant` (a API
 * da Vippin) vira `sistema`; quando foi o membro ou o criador pelo nosso
 * botão, o `canceled_by` já foi gravado antes e o sync não deve sobrescrever.
 */
export function cancelCauseActor(cause: SubscriptionCancelCause): MemberSubscriptionCanceledBy {
  switch (cause) {
    case "customer_portal":
    case "customer_refund":
    case "pix_authorization_refused":
      return "membro";
    case "max_retries":
    case "dispute":
    case "account_closed":
    case "unknown":
      return "abacatepay";
    case "merchant":
      return "sistema";
  }
}

export const SUBSCRIPTION_CANCEL_CAUSE_LABELS: Record<SubscriptionCancelCause, string> = {
  merchant: "Cancelada",
  customer_portal: "Cancelada pelo membro",
  customer_refund: "Reembolsada a pedido do membro",
  max_retries: "Cancelada depois de várias cobranças recusadas",
  dispute: "Contestada no cartão",
  pix_authorization_refused: "Autorização do Pix cancelada no banco",
  account_closed: "Conta de pagamento encerrada",
  unknown: "Cancelada",
};

export function subscriptionCheckoutOptions(method: SubscriptionPaymentMethod) {
  return {
    methods: [method],
    ...(method === "card" ? { maxInstallments: 1, retryPolicy: { ...SUBSCRIPTION_RETRY_POLICY } } : {}),
  };
}

export function cancellationReversal(cause: SubscriptionCancelCause) {
  if (cause === "customer_refund") return "refunded";
  if (cause === "dispute") return "disputed";
  return undefined;
}

export function paymentFailedNotice(method: SubscriptionPaymentMethod, accessUntilLabel: string): string {
  return method === "pix"
    ? `O banco recusou o débito do Pix Automático. Confira a autorização no app do seu banco para não perder o acesso, que vale até ${accessUntilLabel}.`
    : `A AbacatePay vai tentar de novo nos próximos dias. Atualize o cartão para não perder o acesso, que vale até ${accessUntilLabel}.`;
}

export function membershipPaymentText(
  subscription: Pick<MyMembershipSubscription, "paymentMethod" | "status" | "cardBrand" | "cardLastFour">,
  graceEnd?: string
) {
  const { paymentMethod, status, cardBrand, cardLastFour } = subscription;
  const suffix = graceEnd ? `; seu acesso vale até ${graceEnd}.` : ".";
  if (paymentMethod === "pix") {
    return {
      label: "Pix Automático",
      action: "Gerenciar pagamento",
      failure: "O banco recusou o último débito. Confira a autorização do Pix Automático no app do seu banco" + suffix,
    };
  }
  return {
    label: cardBrand && cardLastFour
      ? `${cardBrand.charAt(0).toUpperCase() + cardBrand.slice(1).toLowerCase()} final ${cardLastFour}`
      : undefined,
    action: status === "inadimplente" ? "Trocar cartão" : "Gerenciar pagamento",
    failure: "A última cobrança não passou. A AbacatePay vai tentar de novo" + suffix,
  };
}
