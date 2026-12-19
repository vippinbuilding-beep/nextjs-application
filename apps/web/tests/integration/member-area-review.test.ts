import assert from "node:assert/strict";
import { test } from "node:test";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createFixture } from "../harness/fixtures.ts";
import { login } from "../harness/recording-session.ts";

test("histórico pago sobrevive à reativação manual e respeita o corte de acesso", async t => {
  // Reusing a membership used to erase paid history or count time after removal.
  const f = await createFixture();
  t.after(() => f.cleanup());
  const db = createSupabaseAdminClient();
  const date = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
  const keys = { area_id: f.areaId, user_id: f.memberId };
  const { data: membership } = await db.from("memberships").insert({
    ...keys, plan_id: f.planId, source: "subscription", active_until: date(20),
  }).select("id").single().throwOnError();
  const membershipId = membership!.id;
  await db.from("member_subscriptions").update({ membership_id: membershipId })
    .eq("id", f.rowId).throwOnError();
  await db.from("membership_charges").insert({
    ...keys, membership_id: membershipId, subscription_id: f.rowId, creator_id: f.creatorId,
    abacate_payment_id: `card_fake_${f.tag}`, payment_method: "card", amount_cents: 1990,
    gateway_fee_cents: 130, platform_fee_cents: 37, creator_net_cents: 1823,
    paid_at: date(-8), period_start: date(-8), period_end: date(20), funds_available_at: date(22),
  }).throwOnError();

  const author = await login(f.memberId);
  const review = { ...keys, rating: 5, text: "Recomendo muito!" };
  await db.from("memberships").update({ source: "manual", active_until: null })
    .eq("id", membershipId).throwOnError();
  await author.from("member_area_reviews").insert(review).throwOnError();
  const owner = await login(f.creatorId);
  assert.ok((await owner.from("member_area_reviews").update({ rating: 1 }).match(keys)).error);
  await owner.from("member_area_reviews").update({ hidden: true }).match(keys).throwOnError();
  assert.ok((await author.from("member_area_reviews").update({ hidden: false }).match(keys)).error);
  await author.from("member_area_reviews").upsert(review, { onConflict: "area_id,user_id" }).throwOnError();
  const { data } = await author.rpc("get_member_area_reviews", { p_area_id: f.areaId }).throwOnError();
  assert.deepEqual(data, []);
  await author.from("member_area_reviews").delete().match(keys).throwOnError();
  await db.from("memberships").update({ source: "subscription", active_until: date(20), access_cut_at: date(-6) })
    .eq("id", membershipId).throwOnError();
  assert.equal((await author.from("member_area_reviews").insert(review)).error?.code, "42501");
});
