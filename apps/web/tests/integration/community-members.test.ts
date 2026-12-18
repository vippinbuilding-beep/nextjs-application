// Bug: the "Membros" tab sorted only by created_at. Members who joined at the
// same instant came back in a different order on each page, so "Ver mais"
// repeated some people and never showed others. Asking past the end (members
// left since the last page) also returned 500 instead of an empty page.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { MEMBER_DIRECTORY_PAGE_SIZE } from "@vippin/core/domain/community";
import { listCommunityMembers } from "@/lib/community/community-server";
import { createFixture } from "../harness/fixtures.ts";

test("member pages are stable with equal join times and empty past the end", async (t) => {
  const f = await createFixture();
  const db = createSupabaseAdminClient();
  const extra: string[] = [];
  t.after(async () => {
    for (const id of extra) await db.auth.admin.deleteUser(id);
    await f.cleanup();
  });

  const count = MEMBER_DIRECTORY_PAGE_SIZE + 6;
  for (let i = 0; i < count; i += 1) {
    const email = `diretorio-${f.tag}-${i}@teste.vippin`;
    const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
    if (error || !data.user) throw error ?? new Error("createUser");
    extra.push(data.user.id);
    await db.from("profiles").upsert({ id: data.user.id, email, name: `Pessoa ${i}` }).throwOnError();
  }
  // Same instant for everyone, like a batch import.
  const joinedAt = new Date().toISOString();
  await db.from("memberships").insert(extra.map((user_id) => ({
    area_id: f.areaId, plan_id: f.planId, user_id, created_at: joinedAt,
  }))).throwOnError();

  const viewer = { userId: f.creatorId, areaId: f.areaId, creatorId: f.creatorId, isOwner: true };
  const seen: string[] = [];
  let offset = 0;
  for (let page = 0; page < 5; page += 1) {
    const result = await listCommunityMembers(viewer, { offset, query: "" });
    const members = result.people.filter((person) => !person.isOwner);
    seen.push(...members.map((person) => person.id));
    offset += members.length;
    if (!result.hasMore) break;
  }
  assert.equal(new Set(seen).size, seen.length, "a member showed up twice");
  assert.deepEqual([...seen].sort(), [...extra].sort());

  const past = await listCommunityMembers(viewer, { offset: 1_000, query: "" });
  assert.deepEqual(past.people, []);
  assert.equal(past.hasMore, false);
});
