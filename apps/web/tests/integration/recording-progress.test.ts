import assert from "node:assert/strict";
import { test } from "node:test";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { SupabaseRecordingRepository } from "@vippin/supabase/infrastructure/supabase/supabase-recording-repository";
import { createFixture } from "../harness/fixtures.ts";
import { login } from "../harness/recording-session.ts";

test("progress is private, access-controlled and stays completed on replay", async (t) => {
  const f = await createFixture();
  t.after(() => f.cleanup());
  const db = createSupabaseAdminClient();
  const id = crypto.randomUUID();
  await db.from("recordings").insert({
    id, area_id: f.areaId, creator_id: f.creatorId, title: "Video", slug: "video",
    status: "ready", published: true,
  }).throwOnError();
  const client = await login(f.memberId);
  const member = new SupabaseRecordingRepository(client);
  await assert.rejects(member.saveProgress(id, 10, 100));
  await db.from("memberships").insert({
    area_id: f.areaId, plan_id: f.planId, user_id: f.memberId,
  }).throwOnError();

  await member.saveProgress(id, 89.5, 100);
  const read = async () => (await member.listMyProgress(f.areaId))[0];
  assert.equal((await read()).completed, false);
  await member.saveProgress(id, 90, 100);
  assert.equal((await read()).completed, true);
  await member.saveProgress(id, 110, 100);
  assert.equal((await read()).positionSeconds, 100);
  await member.saveProgress(id, 6, 100);
  const replay = await read();
  assert.equal(replay.recordingId, id);
  assert.equal(replay.positionSeconds, 6);
  assert.equal(replay.completed, true);
  const owner = await login(f.creatorId);
  const rows = await owner.from("recording_progress").select().eq("recording_id", id).throwOnError();
  assert.deepEqual(rows.data, []);
  await db.from("recordings").update({ published: false }).eq("id", id).throwOnError();
  await assert.rejects(new SupabaseRecordingRepository(owner).saveProgress(id, 10, 100));
  assert.deepEqual(await member.listMyProgress(f.areaId), []);
});
