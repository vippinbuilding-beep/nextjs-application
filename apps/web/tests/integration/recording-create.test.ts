import assert from "node:assert/strict";
import { test } from "node:test";
import { SupabaseRecordingRepository } from "@vippin/supabase/infrastructure/supabase/supabase-recording-repository";
import { createFixture } from "../harness/fixtures.ts";
import { login } from "../harness/recording-session.ts";

// Bug: creating a video failed with "new row violates row-level security policy
// for table recordings". The insert passed, but returning the new row went
// through the read policy, whose lookup could not see the row yet.
test("the creator creates a video with their own session", async (t) => {
  const f = await createFixture();
  t.after(() => f.cleanup());
  const creator = new SupabaseRecordingRepository(await login(f.creatorId));
  const video = await creator.create(f.areaId, { title: "Aula nova", description: null, eventId: null });
  assert.equal(video.title, "Aula nova");
  assert.equal(video.creatorId, f.creatorId);
  assert.equal(video.published, false);

  // A member still cannot see a draft.
  const member = new SupabaseRecordingRepository(await login(f.memberId));
  assert.equal(await member.getById(video.id), null);
});
