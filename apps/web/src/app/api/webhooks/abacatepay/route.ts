import type { NextRequest } from "next/server";

import { finalizeOrder } from "@/lib/payments/finalize";
import { finalizeAskMeQuestion } from "@/lib/payments/ask-me-finalize";
import { handleSubscriptionEvent } from "@/lib/member-subscriptions/sync-server";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import {
  isSubscriptionCheckoutEvent,
  parseSubscriptionEvent,
  readWebhookEnvelope,
  verifyAbacatePaySignature,
  verifyAbacatePayWebhookSecret,
} from "@vippin/supabase/infrastructure/abacatepay/abacatepay-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Menor que a reserva de `claim_payment_webhook_event` (90 s): uma execução
// lenta não se sobrepõe a outra que retomou o mesmo evento.
export const maxDuration = 60;

/**
 * AbacatePay webhook endpoint.
 *
 * Security model:
 *   1. The per-webhook secret (`X-Webhook-Secret` header or `?webhookSecret=`)
 *      must match our env — this is what authenticates AbacatePay.
 *   2. `X-Webhook-Signature` must be the HMAC-SHA256 of the raw body with
 *      AbacatePay's public key. The key is public, so this only proves the
 *      body arrived intact (every event type is signed: checked in the sandbox).
 *   3. We NEVER trust the payload's claim that a payment happened. `finalizeOrder`
 *      re-checks the charge status directly with AbacatePay before granting
 *      access or repassing money, so even a forged-but-authenticated request
 *      cannot unlock a product that wasn't actually paid.
 *
 * Every event goes through the `payment_webhook_events` inbox:
 *   - `claim_payment_webhook_event` stores it and reserves it atomically, so
 *     two simultaneous deliveries of the same event never run together (the
 *     second gets 503, which AbacatePay retries; it doesn't retry 4xx);
 *   - an event already processed returns 200 without running again;
 *   - one that failed (we answer 500) runs again when AbacatePay retries it.
 * If the inbox is unavailable (e.g. code deployed before the migration), the
 * event is processed without it rather than failing every payment.
 *
 * Configure the endpoint in the dashboard as:
 *   https://<domain>/api/webhooks/abacatepay?webhookSecret=<ABACATEPAY_WEBHOOK_SECRET>
 * subscribed to `transparent.completed` (and, for member subscriptions,
 * `subscription.*` and `checkout.*`).
 */
export async function POST(request: NextRequest) {
  // Sem o segredo configurado é erro nosso, não do remetente: 500 para a
  // AbacatePay reenviar quando a variável voltar (401 não é reenviado).
  if (!process.env.ABACATEPAY_WEBHOOK_SECRET) {
    console.error("[webhooks/abacatepay] ABACATEPAY_WEBHOOK_SECRET não configurado");
    return Response.json({ error: "Webhook not configured" }, { status: 500 });
  }

  const authorized = verifyAbacatePayWebhookSecret(
    {
      header: request.headers.get("x-webhook-secret"),
      query: request.nextUrl.searchParams.get("webhookSecret"),
    },
    process.env.ABACATEPAY_WEBHOOK_SECRET
  );
  if (!authorized) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rawBody = new Uint8Array(await request.arrayBuffer());
  if (!verifyAbacatePaySignature(rawBody, request.headers.get("x-webhook-signature"))) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: WebhookPayload;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(rawBody));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return Response.json({ error: "Invalid payload" }, { status: 400 });
    }
    payload = parsed as WebhookPayload;
  } catch {
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }

  const envelope = readWebhookEnvelope(payload);
  if (!envelope) return runWithoutInbox(payload);

  const admin = createSupabaseAdminClient();
  const { data: claims, error: claimError } = await admin.rpc("claim_payment_webhook_event", {
    p_id: envelope.id,
    p_event: envelope.event,
    p_payload: payload,
    p_lease_seconds: 90,
  });
  const claim = (claims as ClaimRow[] | null)?.[0];
  if (claimError || !claim) {
    console.error("[webhooks/abacatepay] caixa de entrada indisponível:", claimError?.message);
    return runWithoutInbox(payload);
  }

  if (!claim.claimed) {
    if (claim.already_processed) {
      return Response.json({ received: true, duplicate: true });
    }
    // Outra entrega deste evento está processando agora. 503 para a AbacatePay
    // reenviar (ela só reenvia timeout, 5xx, 408 e 429; um 409 se perderia).
    return Response.json({ error: "Event is being processed" }, { status: 503 });
  }

  try {
    await processEvent(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Processing failed";
    const { error } = await admin
      .from("payment_webhook_events")
      .update({ processing_started_at: null, last_error: message.slice(0, 2000) })
      .eq("id", envelope.id);
    if (error) console.error("[webhooks/abacatepay] falha ao registrar erro:", error.message);
    return Response.json({ error: message }, { status: 500 });
  }

  const { error: doneError } = await admin
    .from("payment_webhook_events")
    .update({
      processed_at: new Date().toISOString(),
      processing_started_at: null,
      last_error: null,
    })
    .eq("id", envelope.id);
  if (doneError) {
    // O evento já foi processado (e o processamento é idempotente): não pede
    // reenvio, só registra.
    console.error("[webhooks/abacatepay] falha ao marcar processado:", doneError.message);
  }
  return Response.json({ received: true });
}

interface ClaimRow {
  claimed: boolean;
  already_processed: boolean;
  attempts: number;
}

async function runWithoutInbox(payload: WebhookPayload): Promise<Response> {
  try {
    await processEvent(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Processing failed";
    return Response.json({ error: message }, { status: 500 });
  }
  return Response.json({ received: true });
}

/**
 * Roteia o evento. Sempre resolve sem erro para eventos que não tratamos
 * (reembolsos, transferências...), para não serem reenviados para sempre.
 */
async function processEvent(payload: WebhookPayload): Promise<void> {
  // Cada ciclo pago de assinatura também dispara `checkout.completed`; a
  // assinatura é tratada só pelo `subscription.*`.
  if (isSubscriptionCheckoutEvent(payload)) return;

  const subscriptionEvent = parseSubscriptionEvent(payload);
  if (subscriptionEvent) {
    await handleSubscriptionEvent(subscriptionEvent);
    return;
  }

  const orderId = await resolveOrderId(payload);
  if (orderId) await finalizeOrder(orderId);

  const askMeQuestionId = await resolveAskMeQuestionId(payload);
  if (askMeQuestionId) await finalizeAskMeQuestion(askMeQuestionId);
}

interface WebhookPayload {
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
