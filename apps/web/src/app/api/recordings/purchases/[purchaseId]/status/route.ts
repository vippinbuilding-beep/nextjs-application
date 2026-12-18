import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { finalizeRecordingPurchase } from "@/lib/payments/recording-finalize";
import { currentUserId, failure } from "@/lib/recordings/recordings-server";
import type { RecordingPurchaseStatusResponse } from "@/lib/recordings/api-contract";

export async function GET(_: Request, { params }: { params: Promise<{ purchaseId: string }> }) {
  const user = await currentUserId();
  if (!user) return failure(401, "Entre na sua conta.");
  const { purchaseId } = await params;
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(purchaseId)) return failure(404);
  const read = () => createSupabaseAdminClient().from("recording_purchases").select("status,superseded")
    .eq("id", purchaseId).eq("buyer_id", user).maybeSingle().throwOnError();
  let { data } = await read();
  if (!data) return failure(404, "Compra não encontrada.");
  if (data.status === "pending" || data.superseded) {
    await finalizeRecordingPurchase(purchaseId);
    data = (await read()).data;
  }
  if (!data) return failure(404);
  return Response.json({ status: data.status } satisfies RecordingPurchaseStatusResponse,
    { headers: { "Cache-Control": "private, no-store" } });
}
