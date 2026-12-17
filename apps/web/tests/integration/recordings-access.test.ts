import { test } from "node:test";
import assert from "node:assert/strict";
import { createFixture } from "../harness/fixtures.ts";
import { login, context, request } from "../harness/recording-session.ts";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { SupabaseRecordingRepository } from "@vippin/supabase/infrastructure/supabase/supabase-recording-repository";
import { GET as media } from "@/app/api/recordings/[id]/media/route";
import { POST as publish } from "@/app/api/recordings/[id]/publish/route";
import { POST as complete } from "@/app/api/recordings/[id]/complete/route";
import { GET as meet } from "@/app/api/member-events/[id]/meet/route";

test("recording access, upload validation and purchase isolation", async (t) => {
  const f = await createFixture();
  const db = createSupabaseAdminClient();
  const id = crypto.randomUUID();
  const path = `${f.creatorId}/${id}/video.mp4`;
  t.after(async () => {
    await db.storage.from("recordings").remove([path]);
    await db.from("recording_purchases").delete().eq("creator_id", f.creatorId);
    await f.cleanup();
  });
  const base = { area_id: f.areaId, creator_id: f.creatorId, title: "Recording" };
  const event = crypto.randomUUID();
  await db.from("events").insert({ id: event, area_id: f.areaId, title: "Event", slug: "event",
    starts_at: new Date().toISOString() }).throwOnError();
  const other = crypto.randomUUID();
  await db.from("recordings").insert([
    { ...base, id, slug: "video", storage_path: path, event_id: event, status: "uploading", published: false },
    { ...base, id: other, slug: "other", status: "ready", published: true },
  ]).throwOnError();
  const play = () => media(request(), context(id));
  const show = () => publish(request({ published: true }), context(id));
  assert.equal((await play()).status, 401);
  const owner = new SupabaseRecordingRepository(await login(f.creatorId));
  assert.equal((await show()).status, 400);
  const bucket = db.storage.from("recordings");
  const upload = await bucket.upload(path, new Uint8Array([1]), { contentType: "image/png" });
  assert.ifError(upload.error);
  assert.equal((await complete(request({ durationSeconds: null }), context(id))).status, 400);
  assert.equal((await owner.getById(id))?.status, "failed");
  await db.from("recordings").update({ status: "uploading" }).eq("id", id).throwOnError();
  const info = t.mock.method(Object.getPrototypeOf(bucket), "info", async () => ({
    data: { metadata: { mimetype: "video/mp4", size: 2147483649 } }, error: null,
  }));
  assert.equal((await complete(request({ durationSeconds: null }), context(id))).status, 400);
  assert.equal((await owner.getById(id))?.status, "failed");
  info.mock.restore();
  await db.from("recordings").update({ status: "uploading" }).eq("id", id).throwOnError();
  const replace = await bucket.upload(path, new Uint8Array([1]), { contentType: "video/mp4" });
  assert.ifError(replace.error);
  assert.equal((await complete(request({ durationSeconds: 60 }), context(id))).status, 200);
  assert.equal((await show()).status, 200);
  const buyer = await login(f.memberId);
  assert.equal((await play()).status, 403);
  assert.equal((await show()).status, 403);
  await db.from("memberships").insert({ area_id: f.areaId, plan_id: f.planId, user_id: f.memberId }).throwOnError();
  const response = await play();
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  await db.from("memberships").update({ active_until: new Date(0).toISOString() }).eq("area_id", f.areaId).throwOnError();
  const purchase = { buyer_id: f.memberId, creator_id: f.creatorId, amount_cents: 1000,
    creator_amount_cents: 900, platform_fee_cents: 100 };
  await db.from("recording_purchases").insert({ ...purchase, recording_id: other,
    status: "paid", paid_at: new Date().toISOString() }).throwOnError();
  assert.equal((await play()).status, 403);
  await db.from("recording_purchases").insert({ ...purchase, recording_id: id, event_id: event }).throwOnError();
  await owner.updateSale(id, { forSale: true, priceCents: 2000 });
  const pending = await db.from("recording_purchases").select().eq("recording_id", id).single().throwOnError();
  assert.equal(pending.data.amount_cents, 1000);
  await db.from("recording_purchases").update({ status: "paid", paid_at: new Date().toISOString() })
    .eq("recording_id", id).throwOnError();
  assert.equal((await play()).status, 302);
  for (const table of ["events", "community_channels"]) {
    assert.deepEqual((await buyer.from(table).select().eq("area_id", f.areaId).throwOnError()).data, []);
  }
  assert.equal((await meet(request() as never, context(event))).status, 403);
});
