import "server-only";

import { recordingReversalFromEvent } from "@vippin/core/domain/recording";
import { finalizeRecordingPurchase, reverseRecordingPurchase } from "@/lib/payments/recording-finalize";
import { finalizeOrder } from "@/lib/payments/finalize";
import { finalizeAskMeQuestion } from "@/lib/payments/ask-me-finalize";
import {
  handleSubscriptionChargeEvent,
  handleSubscriptionEvent,
} from "@/lib/member-subscriptions/sync-server";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import {
  isSubscriptionCheckoutEvent,
  parseSubscriptionCheckoutChargeEvent,
  parseSubscriptionEvent,
} from "@vippin/supabase/infrastructure/abacatepay/abacatepay-webhook";

/**
 * Processamento dos eventos da AbacatePay, usado pelo webhook e pelo cron que
 * reprocessa a caixa de entrada (`payment_webhook_events`). Idempotente.
 */

/**
 * Roteia o evento. Sempre resolve sem erro para eventos que não tratamos
 * (reembolsos, transferências...), para não serem reenviados para sempre.
 */
export async function processAbacatePayEvent(payload: WebhookPayload): Promise<void> {
  // Reembolso e disputa de uma cobrança de assinatura vêm como `checkout.*`.
  const chargeEvent = parseSubscriptionCheckoutChargeEvent(payload);
  if (chargeEvent) {
    await handleSubscriptionChargeEvent(chargeEvent);
    return;
  }
  // Cada ciclo pago de assinatura também dispara `checkout.completed`; a
  // assinatura é tratada só pelo `subscription.*`.
  if (isSubscriptionCheckoutEvent(payload)) return;

  const subscriptionEvent = parseSubscriptionEvent(payload);
  if (subscriptionEvent) {
    await handleSubscriptionEvent(subscriptionEvent);
    return;
  }
  // O formato do reembolso/disputa de assinatura não foi visto na sandbox:
  // o que não reconhecemos vira alerta em vez de sumir em silêncio.
  const eventName = typeof payload.event === "string" ? payload.event : "";
  if (eventName.startsWith("subscription.")) {
    console.error("[assinatura] ALERTA: evento de assinatura em formato não reconhecido; conferir:", {
      id: payload.id,
      event: eventName,
    });
    return;
  }

  const purchaseId = await resolveRecordingPurchaseId(payload);
  if (purchaseId) {
    // Estorno/disputa de gravação corta o acesso e segura o repasse; o resto
    // (pagamento confirmado) passa pela conferência com o gateway.
    const reversal = recordingReversalFromEvent(eventName);
    if (reversal) await reverseRecordingPurchase(purchaseId, reversal);
    else await finalizeRecordingPurchase(purchaseId);
    return;
  }

  const orderId = await resolveOrderId(payload);
  if (orderId) await finalizeOrder(orderId);

  const askMeQuestionId = await resolveAskMeQuestionId(payload);
  if (askMeQuestionId) await finalizeAskMeQuestion(askMeQuestionId);

  if (!orderId && !askMeQuestionId && UNMATCHED_REVERSAL_EVENTS.has(eventName)) {
    console.error(
      "[assinatura] ALERTA: reembolso/contestação que não ligamos a nada; se for de assinatura, conferir o acesso e travar o repasse:",
      { id: payload.id, event: eventName }
    );
  }
}

/** Reembolso e disputa: nunca devem passar sem dono. */
const UNMATCHED_REVERSAL_EVENTS = new Set(["checkout.refunded", "checkout.disputed", "checkout.lost"]);

export interface WebhookPayload {
  id?: string;
  event?: string;
  data?: {
    id?: string;
    metadata?: Record<string, unknown>;
    transparent?: {
      id?: string;
      metadata?: Record<string, unknown>;
    };
    pixQrCode?: { id?: string };
    transaction?: { id?: string };
    [key: string]: unknown;
  };
}

/** AbacatePay v2 nests charge data under `data.transparent`; older shapes are kept as fallback. */
function extractTransparentCharge(payload: WebhookPayload): {
  chargeId: string | null;
  metadata: Record<string, unknown>;
} {
  const data = payload.data ?? {};
  const transparent = data.transparent;

  if (transparent && typeof transparent === "object") {
    return {
      chargeId: typeof transparent.id === "string" ? transparent.id : null,
      metadata: transparent.metadata ?? {},
    };
  }

  const chargeId =
    data.pixQrCode?.id ??
    (typeof data.id === "string" ? data.id : null) ??
    data.transaction?.id ??
    null;

  return {
    chargeId: chargeId ?? null,
    metadata: data.metadata ?? {},
  };
}

function metadataString(
  metadata: Record<string, unknown>,
  key: string
): string | null {
  const value = metadata[key];
  return typeof value === "string" && value ? value : null;
}

/**
 * Finds our order for the incoming event. Prefers the `orderId` we stamped into
 * the charge metadata; falls back to matching the provider's charge id against
 * `orders.abacate_charge_id`.
 */
async function resolveOrderId(payload: WebhookPayload): Promise<string | null> {
  const { chargeId, metadata } = extractTransparentCharge(payload);

  const fromMetadata = metadataString(metadata, "orderId");
  if (fromMetadata) return fromMetadata;

  if (!chargeId) return null;

  const admin = createSupabaseAdminClient();
  const { data: order, error } = await admin
    .from("orders")
    .select("id")
    .eq("abacate_charge_id", chargeId)
    .maybeSingle();
  // Erro do banco não é "pedido não encontrado": falha para a AbacatePay reenviar.
  if (error) throw new Error(error.message);

  return order?.id ?? null;
}

async function resolveAskMeQuestionId(
  payload: WebhookPayload
): Promise<string | null> {
  const { chargeId, metadata } = extractTransparentCharge(payload);

  const fromMetadata = metadataString(metadata, "askMeQuestionId");
  if (fromMetadata) return fromMetadata;

  if (!chargeId) return null;

  const admin = createSupabaseAdminClient();
  const { data: question, error } = await admin
    .from("ask_me_questions")
    .select("id")
    .eq("abacate_charge_id", chargeId)
    .maybeSingle();
  if (error) throw new Error(error.message);

  return question?.id ?? null;
}

async function resolveRecordingPurchaseId(payload: WebhookPayload): Promise<string | null> {
  const { chargeId, metadata } = extractTransparentCharge(payload);
  const id = metadataString(metadata, "recordingPurchaseId");
  if (id) return id;
  if (!chargeId) return null;
  const { data } = await createSupabaseAdminClient().from("recording_purchases")
    .select("id").eq("abacate_charge_id", chargeId).maybeSingle().throwOnError();
  return data?.id ?? null;
}
