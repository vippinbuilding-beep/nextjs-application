// Bug: "Online agora" came from Realtime Presence, whose key the browser
// picks. A member joined with the creator's id and made the creator look
// online, doing whatever the member chose. Now the database writes the row
// with auth.uid() and the list is read back from there.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createFixture } from "../harness/fixtures.ts";
import { login } from "../harness/recording-session.ts";

test("presence is written only as the logged-in user and read back from the database", async (t) => {
  const f = await createFixture();
  t.after(() => f.cleanup());
  const db = createSupabaseAdminClient();
  const member = await login(f.memberId);
  const touch = (activity: unknown, extra: Record<string, unknown> = {}) =>
    member.rpc("touch_area_presence", { p_area_id: f.areaId, p_activity: activity, ...extra });

  // Without access to the area there is no presence at all.
  assert.ok((await touch({ kind: "home" })).error);
  await db.from("memberships").insert({
    area_id: f.areaId, plan_id: f.planId, user_id: f.memberId,
  }).throwOnError();

  // There is no way to name another user: no such parameter, no direct writes.
  assert.ok((await touch({ kind: "home" }, { p_user_id: f.creatorId })).error);
  const forged = await member.from("area_presence").insert({
    area_id: f.areaId, user_id: f.creatorId, activity: { kind: "agenda" },
  });
  assert.ok(forged.error);
  const forgedUpdate = await member.from("area_presence")
    .update({ user_id: f.creatorId }).eq("area_id", f.areaId);
  assert.ok(forgedUpdate.error);

  // Free text and unknown shapes are refused by the CHECK.
  assert.ok((await touch("promoção, me chama no WhatsApp")).error);
  assert.ok((await touch({ kind: "custom", text: "promoção" })).error);
  assert.ok((await touch({ kind: "home", text: "promoção" })).error);

  const { error } = await touch({ kind: "agenda" });
  assert.equal(error, null);

  // The creator sees the member (and only the member: the creator never joined).
  const creator = await login(f.creatorId);
  const list = async (client = creator) => {
    const { data, error: listError } = await client.rpc("list_area_presence", { p_area_id: f.areaId });
    assert.equal(listError, null);
    return data as { user_id: string; activity: unknown }[];
  };
  assert.deepEqual(await list(), [{ user_id: f.memberId, activity: { kind: "agenda" } }]);

  // A channel outside the viewer's plan never shows its name.
  const { data: vip } = await db.from("member_plans")
    .insert({ area_id: f.areaId, name: "Plano VIP", price_cents: 4990 })
    .select("id").single().throwOnError();
  await db.from("community_channels").insert({
    area_id: f.areaId, name: `vip-${f.tag}`, plan_ids: [vip!.id],
  }).throwOnError();
  await member.rpc("touch_area_presence", {
    p_area_id: f.areaId, p_activity: { kind: "channel", channel: `vip-${f.tag}` },
  }).throwOnError();
  assert.deepEqual(await list(member), [{ user_id: f.memberId, activity: { kind: "community" } }]);
  assert.deepEqual(await list(), [
    { user_id: f.memberId, activity: { kind: "channel", channel: `vip-${f.tag}` } },
  ]);

  // A page that stopped sending the heartbeat drops off after 90 s.
  await db.from("area_presence").update({ last_seen_at: new Date(Date.now() - 120_000).toISOString() })
    .eq("area_id", f.areaId).throwOnError();
  assert.deepEqual(await list(), []);

  // Leaving removes only your own row.
  await touch(null);
  await creator.rpc("leave_area_presence", { p_area_id: f.areaId }).throwOnError();
  assert.deepEqual(await list(), [{ user_id: f.memberId, activity: null }]);
  await member.rpc("leave_area_presence", { p_area_id: f.areaId }).throwOnError();
  assert.deepEqual(await list(), []);
});
