import {
  BUY_RECORDING_REFUSAL_MESSAGES, RECORDING_CHARGE_DESCRIPTION, canBuyRecording,
} from "@vippin/core/domain/recording";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { getPaymentGateway } from "@vippin/supabase/factories/payment-factory";
import { splitAmount, validateGrossCoversSaleFees } from "@/lib/payments/split";
import { finalizeRecordingPurchase } from "@/lib/payments/recording-finalize";
import type { RecordingCheckoutResponse } from "@/lib/recordings/api-contract";
import { currentUserId, failure, getRecordingAccess, readRecording, type RecordingContext } from "@/lib/recordings/recordings-server";

export async function POST(_: Request, context: RecordingContext) {
  const buyer = await currentUserId();
  if (!buyer) return failure(401, "Entre na sua conta.");
  const { id } = await context.params;
  const recording = await readRecording(id);
  if (!recording?.published || recording.status !== "ready" || !recording.forSale || !recording.priceCents)
    return failure(404);
  const check = canBuyRecording(await getRecordingAccess(id, buyer), recording);
  if (!check.ok) return failure(400, BUY_RECORDING_REFUSAL_MESSAGES[check.reason]);
  const amountCents = recording.priceCents;
  const error = validateGrossCoversSaleFees(amountCents);
  if (error) return failure(400, error);
  const db = createSupabaseAdminClient();
  const { data: creator } = await db.from("profiles").select("pix_key")
    .eq("id", recording.creatorId).single().throwOnError();
  if (!creator.pix_key) return failure(400, "O criador ainda não pode receber pagamentos.");

  const { data: pending } = await db.from("recording_purchases").select()
    .eq("buyer_id", buyer).eq("recording_id", id).eq("status", "pending").maybeSingle().throwOnError();
  const busy = () => failure(400, "Pagamento em preparação. Tente novamente em instantes.");
  if (pending) {
    if (!pending.abacate_charge_id && Date.parse(pending.created_at) > Date.now() - 120000) return busy();
    if (pending.abacate_charge_id && pending.br_code && pending.br_code_base64 &&
        pending.amount_cents === amountCents && Date.parse(pending.charge_expires_at) > Date.now()) {
      return Response.json({
        purchaseId: pending.id, amountCents, brCode: pending.br_code,
        // Mesmo formato da cobrança nova (o banco devolve `+00:00`).
        brCodeBase64: pending.br_code_base64, expiresAt: new Date(pending.charge_expires_at).toISOString(),
      } satisfies RecordingCheckoutResponse);
    }
    if (await finalizeRecordingPurchase(pending.id) !== "not_paid")
      return failure(400, BUY_RECORDING_REFUSAL_MESSAGES.already_bought);
    await db.from("recording_purchases").update({ status: "expired", superseded: true })
      .eq("id", pending.id).eq("status", "pending").throwOnError();
  }

  const split = splitAmount(amountCents);
  const result = await db.from("recording_purchases").insert({
    recording_id: id, event_id: recording.eventId, creator_id: recording.creatorId, buyer_id: buyer,
    amount_cents: amountCents, platform_fee_cents: split.platformFeeCents,
    creator_amount_cents: split.creatorAmountCents,
  }).select("id").single();
  if (result.error?.code === "23505") return busy();
  if (result.error) throw result.error;
  const purchaseId = result.data.id;
  try {
    const charge = await getPaymentGateway().createPixCharge({
      amountCents, description: RECORDING_CHARGE_DESCRIPTION, expiresInSeconds: 3600,
      metadata: { recordingPurchaseId: purchaseId },
    });
    const expiresAt = (charge.expiresAt ?? new Date(Date.now() + 3600000)).toISOString();
    await db.from("recording_purchases").update({
      abacate_charge_id: charge.id, br_code: charge.brCode, br_code_base64: charge.brCodeBase64,
      charge_expires_at: expiresAt,
    }).eq("id", purchaseId).eq("status", "pending").select("id").single().throwOnError();
    return Response.json({
      purchaseId, amountCents, brCode: charge.brCode, brCodeBase64: charge.brCodeBase64, expiresAt,
    } satisfies RecordingCheckoutResponse);
  } catch {
    await db.from("recording_purchases").update({ status: "expired" })
      .eq("id", purchaseId).eq("status", "pending").is("abacate_charge_id", null);
    return failure(400, "Não foi possível gerar o Pix. Tente novamente.");
  }
}
