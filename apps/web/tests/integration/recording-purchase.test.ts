import { test } from "node:test";
import assert from "node:assert/strict";
import { createFixture } from "../harness/fixtures.ts";
import { login, request, context } from "../harness/recording-session.ts";
import { pix } from "../harness/fake-payment-factory.ts";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { BUY_RECORDING_REFUSAL_MESSAGES as messages } from "@vippin/core/domain/recording";
import { POST } from "@/app/api/recordings/[id]/checkout/route";
import { GET } from "@/app/api/recordings/purchases/[purchaseId]/status/route";
import { processAbacatePayEvent } from "@/lib/payments/abacatepay-events";
import { finalizeRecordingPurchase } from "@/lib/payments/recording-finalize";
import { getCreatorPayoutBalance, withdrawCreatorPayout } from "@/lib/payments/creator-withdraw";
import { getRecordingAccess } from "@/lib/recordings/recordings-server";

test("recording checkout, repricing, concurrent confirmation and payout", async (t) => {
  const f = await createFixture();
  const db = createSupabaseAdminClient();
  t.after(async () => {
    await db.from("recording_purchases").delete().eq("creator_id", f.creatorId);
    await f.cleanup();
  });
  const id = crypto.randomUUID();
  const checkout = () => POST(request(), context(id));
  const refused = async (reason: keyof typeof messages) => {
    const response = await checkout();
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, messages[reason]);
  };
  const edit = (patch: object) => db.from("recordings").update(patch).eq("id", id).throwOnError();
  await db.from("recordings").insert({ id, area_id: f.areaId, creator_id: f.creatorId,
    title: "Test", slug: "test", for_sale: true, price_cents: 5000 }).throwOnError();
  await login(f.memberId);
  assert.equal((await checkout()).status, 404);
  await edit({ status: "ready" });
  assert.equal((await checkout()).status, 404);
  await edit({ published: true, for_sale: false });
  assert.equal((await checkout()).status, 404);
  await edit({ for_sale: true });
  await login(f.creatorId);
  await refused("owner");
  await login(f.memberId);
  await db.from("memberships").insert({ area_id: f.areaId, plan_id: f.planId, user_id: f.memberId }).throwOnError();
  await refused("member");
  await db.from("memberships").delete().eq("area_id", f.areaId).throwOnError();
  const first = await (await checkout()).json();
  assert.ok(first.purchaseId);
  assert.deepEqual(await (await checkout()).json(), first);
  assert.equal(pix.charges.length, 1);
  pix.chargeStatus = "expired";
  assert.equal(await finalizeRecordingPurchase(first.purchaseId), "not_paid");
  assert.equal(await getRecordingAccess(id, f.memberId), "none");
  pix.chargeStatus = "pending";
  const old = await (await checkout()).json();
  await edit({ price_cents: 6000 });
  const current = await (await checkout()).json();
  assert.equal(current.amountCents, 6000);
  assert.notEqual(current.purchaseId, old.purchaseId);
  const purchase = async (key: string) => (await db.from("recording_purchases")
    .select().eq("id", key).single().throwOnError()).data;
  assert.equal((await purchase(old.purchaseId)).status, "expired");
  assert.equal((await purchase(old.purchaseId)).amount_cents, 5000);
  const purchaseId = current.purchaseId;
  pix.chargeStatus = "paid";
  await Promise.all([
    GET(request(), { params: Promise.resolve({ purchaseId }) }),
    processAbacatePayEvent({ event: "transparent.completed", data: {
      transparent: { id: (await purchase(purchaseId)).abacate_charge_id, metadata: { recordingPurchaseId: purchaseId } },
    } }),
  ]);
  assert.equal(await finalizeRecordingPurchase(purchaseId), "already_paid");
  await refused("already_bought");
  await edit({ for_sale: false });
  assert.equal(await getRecordingAccess(id, f.memberId), "buyer");
  for (const [user, type] of [[f.creatorId, "recording_sale"], [f.memberId, "recording_purchase_confirmed"]]) {
    const { data } = await db.from("notifications").select("id").eq("user_id", user).eq("type", type).throwOnError();
    assert.equal(data.length, 1);
  }
  assert.equal((await getCreatorPayoutBalance(f.creatorId)).accruedCents, (await purchase(purchaseId)).creator_amount_cents);
  assert.equal((await withdrawCreatorPayout(f.creatorId)).ok, true);
  assert.equal((await purchase(purchaseId)).transfer_status, "sent");
  assert.equal(pix.sent.length, 1);
});
