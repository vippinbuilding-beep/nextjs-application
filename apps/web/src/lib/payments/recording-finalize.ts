import "server-only";
import {
  planRecordingPurchaseReversal,
  shouldCheckRecordingCharge,
  type RecordingPurchaseReversal,
} from "@vippin/core/domain/recording";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { getPaymentGateway } from "@vippin/supabase/factories/payment-factory";

export async function finalizeRecordingPurchase(purchaseId: string): Promise<"paid" | "already_paid" | "not_paid"> {
  const db = createSupabaseAdminClient();
  const { data: row } = await db.from("recording_purchases").select()
    .eq("id", purchaseId).maybeSingle().throwOnError();
  if (row?.status === "paid") return "already_paid";
  // Linha expirada continua sendo conferida: o Pix pago no último segundo
  // chega pelo webhook depois que o prazo passou do nosso lado.
  if (!row || !shouldCheckRecordingCharge({ status: row.status, abacateChargeId: row.abacate_charge_id }))
    return "not_paid";

  const status = await getPaymentGateway().getPixChargeStatus(row.abacate_charge_id);
  if (row.status === "pending" && (status === "cancelled" || status === "expired" ||
      (status !== "paid" && row.charge_expires_at && Date.parse(row.charge_expires_at) <= Date.now()))) {
    await db.from("recording_purchases").update({ status: "expired", superseded: false })
      .eq("id", purchaseId).eq("status", "pending").throwOnError();
  }
  if (status !== "paid") return "not_paid";

  // A price change retires a QR from checkout but cannot revoke an actual gateway payment.
  const { data, error } = await db.from("recording_purchases")
    .update({ status: "paid", paid_at: new Date().toISOString(), superseded: false })
    .eq("id", purchaseId).in("status", ["pending", "expired"])
    .select("id").maybeSingle();
  if (error?.code === "23505") {
    console.error("[recordings] Duplicate payment requires manual refund", { purchaseId });
    return "already_paid";
  }
  if (error) throw error;
  if (data) return "paid";
  const latest = await db.from("recording_purchases").select("status").eq("id", purchaseId).single().throwOnError();
  return latest.data.status === "paid" ? "already_paid" : "not_paid";
}

/**
 * Estorno ou disputa de uma compra de gravação (webhook `checkout.*`): corta
 * o acesso e para o repasse que ainda não saiu. Repasse já enviado vira
 * alerta para a equipe cobrar do criador. Idempotente.
 */
export async function reverseRecordingPurchase(
  purchaseId: string,
  reversal: RecordingPurchaseReversal,
): Promise<boolean> {
  const db = createSupabaseAdminClient();
  const { data: row } = await db.from("recording_purchases").select("status,transfer_status")
    .eq("id", purchaseId).maybeSingle().throwOnError();
  if (!row) return false;
  const plan = planRecordingPurchaseReversal(
    { status: row.status, transferStatus: row.transfer_status }, reversal,
  );
  if (!plan) return false;
  const { data: updated } = await db.from("recording_purchases")
    .update({ status: plan.status, transfer_status: plan.transferStatus })
    .eq("id", purchaseId)
    // Mesmo estado que foi lido: um saque no meio do caminho não é apagado.
    .eq("status", row.status).eq("transfer_status", row.transfer_status)
    .select("id").throwOnError();
  if (!updated?.length) throw new Error("A compra mudou durante o estorno/disputa; tente de novo.");
  if (plan.alertSentTransfer) {
    console.error("[recordings] ALERTA: repasse de gravação já enviado ao criador; cobrar manualmente:", {
      purchaseId, reversal,
    });
  }
  return true;
}
