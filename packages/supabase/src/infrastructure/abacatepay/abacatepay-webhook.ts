import { createHmac, timingSafeEqual } from "node:crypto";

import type {
  SubscriptionEvent,
  SubscriptionEventType,
  SubscriptionPaymentMethod,
} from "@vippin/core/payments/subscription-gateway";

/**
 * Chave pública fixa da AbacatePay para o `X-Webhook-Signature` (a mesma
 * para todas as contas; não é segredo). Como qualquer um pode calcular essa
 * assinatura, ela só garante a integridade do corpo; quem autentica a
 * AbacatePay é o segredo do webhook. Fonte:
 * https://docs.abacatepay.com/pages/notificacoes/seguranca
 */
export const ABACATEPAY_WEBHOOK_PUBLIC_KEY =
  "t9dXRhHHo3yDEj5pVDYz0frf7q6bMKyMRmxxCPIPp3RCplBfXRxqlC6ZpiWmOqj4L63qEaeUOtrCI8P0VMUgo6iIga2ri9ogaHFs0WIIywSMg0q7RmBfybe1E5XJcfC4IW3alNqym0tXoAKkzvfEjZxV6bE0oG2zJrNNYmUCKZyV0KZ3JS8Votf9EAWWYdiDkMkpbMdPggfh1EqHlVkMiTady6jOR3hyzGEHrIz2Ret0xHKMbiqkr9HS1JhNHDX9";

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * `X-Webhook-Signature` = base64(HMAC-SHA256(corpo bruto, chave pública)).
 * Tem que ser calculada sobre os bytes recebidos, antes de qualquer parse.
 */
export function verifyAbacatePaySignature(
  rawBody: Uint8Array,
  signature: string | null | undefined
): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", ABACATEPAY_WEBHOOK_PUBLIC_KEY)
    .update(rawBody)
    .digest("base64");
  return safeEqual(expected, signature.trim());
}

/**
 * O segredo definido no cadastro do webhook chega no header
 * `X-Webhook-Secret` e na query `?webhookSecret=`; aceitamos qualquer um.
 */
export function verifyAbacatePayWebhookSecret(
  provided: { header: string | null; query: string | null },
  expected: string | undefined
): boolean {
  if (!expected) return false;
  const candidates = [provided.header, provided.query].filter(
    (value): value is string => typeof value === "string" && value.length > 0
  );
  return candidates.some((value) => safeEqual(value, expected));
}

// ── Payload ────────────────────────────────────────────────────────────────

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : null;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function asInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}

function asDate(value: unknown): Date | undefined {
  const text = asString(value);
  if (!text) return undefined;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

const SUBSCRIPTION_EVENTS: Record<string, SubscriptionEventType> = {
  "subscription.completed": "completed",
  "subscription.renewed": "renewed",
  "subscription.payment_failed": "payment_failed",
  "subscription.cancelled": "cancelled",
  "subscription.plan_changed": "plan_changed",
  "subscription.trial_started": "trial_started",
};

/**
 * Sem o campo, a cobrança segue o método da assinatura. Um valor que não
 * reconhecemos conta como cartão: é o lado seguro do repasse (D+30).
 */
function paymentMethod(value: unknown): SubscriptionPaymentMethod | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return value === "PIX" ? "pix" : "card";
}

/** Id e nome do evento, para a caixa de entrada (qualquer evento). */
export function readWebhookEnvelope(payload: unknown): { id: string; event: string } | null {
  const root = asObject(payload);
  const id = asString(root?.id);
  const event = asString(root?.event);
  return id && event ? { id, event } : null;
}

/**
 * `checkout.completed` de uma cobrança de assinatura. A doc manda tratar só o
 * `subscription.*` (ele chega junto, às vezes antes); este é ignorado.
 */
export function isSubscriptionCheckoutEvent(payload: unknown): boolean {
  const root = asObject(payload);
  const checkout = asObject(asObject(root?.data)?.checkout);
  return asString(root?.event)?.startsWith("checkout.") === true
    && checkout?.frequency === "SUBSCRIPTION";
}

/** Reembolso ou disputa de uma cobrança de assinatura (`checkout.*`). */
export interface SubscriptionCheckoutChargeEvent {
  eventId: string;
  kind: "refunded" | "disputed" | "dispute_lost";
  checkoutId?: string;
  /** O nosso `member_subscriptions.id`. */
  checkoutExternalId?: string;
  metadata: Record<string, unknown>;
  paymentId?: string;
}

const CHECKOUT_CHARGE_EVENTS: Record<string, SubscriptionCheckoutChargeEvent["kind"]> = {
  "checkout.refunded": "refunded",
  "checkout.disputed": "disputed",
  "checkout.lost": "dispute_lost",
};

/**
 * `checkout.refunded` / `checkout.disputed` / `checkout.lost` de uma cobrança
 * de assinatura (`frequency: "SUBSCRIPTION"`). Os outros `checkout.*` de
 * assinatura (o `completed` de cada ciclo) seguem ignorados: o
 * `subscription.*` cobre. Formato do reembolso/disputa não visto na sandbox:
 * lemos o mínimo e com cuidado.
 */
export function parseSubscriptionCheckoutChargeEvent(
  payload: unknown
): SubscriptionCheckoutChargeEvent | null {
  if (!isSubscriptionCheckoutEvent(payload)) return null;
  const root = asObject(payload);
  const kind = CHECKOUT_CHARGE_EVENTS[asString(root?.event) ?? ""];
  const eventId = asString(root?.id);
  if (!kind || !eventId) return null;
  const data = asObject(root?.data);
  const checkout = asObject(data?.checkout);
  const payment = asObject(data?.payment);
  return {
    eventId,
    kind,
    checkoutId: asString(checkout?.id),
    checkoutExternalId: asString(checkout?.externalId),
    metadata: asObject(checkout?.metadata) ?? {},
    paymentId: asString(payment?.id),
  };
}

/**
 * Normaliza um `subscription.*`. Devolve null para outros eventos ou payload
 * sem o id da assinatura. Formato conferido na sandbox (12/12/2026).
 */
export function parseSubscriptionEvent(payload: unknown): SubscriptionEvent | null {
  const root = asObject(payload);
  const eventId = asString(root?.id);
  const type = SUBSCRIPTION_EVENTS[asString(root?.event) ?? ""];
  const data = asObject(root?.data);
  const subscription = asObject(data?.subscription);
  const subscriptionId = asString(subscription?.id);
  if (!eventId || !type || !data || !subscriptionId) return null;

  const checkout = asObject(data.checkout);
  const customer = asObject(data.customer);
  const payment = asObject(data.payment);
  const payer = asObject(data.payerInformation);
  const card = asObject(payer?.CARD);

  const paymentId = asString(payment?.id);
  const paymentAmount = asInteger(payment?.paidAmount) ?? asInteger(payment?.amount);
  const paymentMethods = Array.isArray(payment?.methods) ? payment.methods : [];

  const lastFour = asString(card?.number);
  const brand = asString(card?.brand);

  return {
    eventId,
    type,
    devMode: root?.devMode === true,
    subscriptionId,
    subscriptionStatus:
      subscription?.status === "ACTIVE"
        ? "active"
        : subscription?.status === "CANCELLED"
          ? "cancelled"
          : "unknown",
    checkoutId: asString(checkout?.id),
    checkoutExternalId: asString(checkout?.externalId),
    metadata: asObject(checkout?.metadata) ?? {},
    customerId: asString(customer?.id),
    payment:
      paymentId && paymentAmount !== undefined
        ? {
            id: paymentId,
            amountCents: paymentAmount,
            feeCents: asInteger(payment?.platformFee),
            method: paymentMethod(
              payer?.method ?? subscription?.method ?? paymentMethods[0]
            ),
            status: asString(payment?.status) ?? "UNKNOWN",
            createdAt: asDate(payment?.createdAt),
          }
        : undefined,
    card: lastFour && brand ? { lastFour, brand } : undefined,
    rejectCode: type === "payment_failed"
      ? asString(payment?.rejectCode) ?? asString(data.rejectCode)
      : undefined,
    cancelledDueTo:
      typeof subscription?.cancelledDueTo === "string" ? subscription.cancelledDueTo : null,
    canceledAt: asDate(subscription?.canceledAt),
  };
}

