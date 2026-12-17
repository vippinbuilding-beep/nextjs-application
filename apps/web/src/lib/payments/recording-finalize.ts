import "server-only";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { getPaymentGateway } from "@vippin/supabase/factories/payment-factory";

export async function finalizeRecordingPurchase(purchaseId: string): Promise<"paid" | "already_paid" | "not_paid"> {
  const db = createSupabaseAdminClient();
  const { data: row } = await db.from("recording_purchases").select()
    .eq("id", purchaseId).maybeSingle().throwOnError();
  if (row?.status === "paid") return "already_paid";
  if (!row?.abacate_charge_id || (row.status !== "pending" &&
      !(row.status === "expired" && row.superseded))) return "not_paid";

  const status = await getPaymentGateway().getPixChargeStatus(row.abacate_charge_id);
  if (status === "cancelled" || status === "expired" ||
      (status !== "paid" && row.charge_expires_at && Date.parse(row.charge_expires_at) <= Date.now())) {
    await db.from("recording_purchases").update({ status: "expired", superseded: false })
      .eq("id", purchaseId).neq("status", "paid").neq("status", "refunded").throwOnError();
  }
  if (status !== "paid") return "not_paid";

  // A price change retires a QR from checkout but cannot revoke an actual gateway payment.
  const { data, error } = await db.from("recording_purchases")
    .update({ status: "paid", paid_at: new Date().toISOString(), superseded: false })
    .eq("id", purchaseId).or("status.eq.pending,and(status.eq.expired,superseded.eq.true)")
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
