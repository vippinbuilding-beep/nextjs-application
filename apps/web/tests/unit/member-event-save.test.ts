// Bug: when the event was created but the cover upload failed, the form
// stayed as "new". Saving again created a second event and members got two
// notices; in the agenda dialog the calendar did not even reload.
import assert from "node:assert/strict";
import test from "node:test";

import { saveMemberEvent } from "@/lib/member-events/save";
import type { MemberEvent } from "@vippin/core/models/member-event";

const created = { id: "evt-1", title: "Live" } as MemberEvent;
const data = {
  title: "Live", description: "", startsAt: new Date("2027-01-10T22:00:00Z"),
  durationMinutes: 60, planIds: null, meetUrl: null,
};

function fakeRepository(coverWorks: boolean) {
  let creates = 0;
  return {
    get creates() { return creates; },
    create: async () => { creates += 1; return created; },
    update: async () => created,
    uploadCover: async () => {
      if (!coverWorks) throw new Error("upload falhou");
      return { ...created, coverPath: "cover.png" } as MemberEvent;
    },
  };
}

test("a failed cover keeps the created event and never creates it twice", async () => {
  const repository = fakeRepository(false);
  const file = new File(["x"], "cover.png", { type: "image/png" });
  const result = await saveMemberEvent(repository, { areaId: "area", event: null, data, coverFile: file });
  assert.equal(result.saved.id, "evt-1");
  assert.equal(result.coverFailed, true);
  assert.equal(repository.creates, 1);
});

test("with a working cover, the saved event carries it", async () => {
  const repository = fakeRepository(true);
  const file = new File(["x"], "cover.png", { type: "image/png" });
  const result = await saveMemberEvent(repository, { areaId: "area", event: null, data, coverFile: file });
  assert.equal(result.coverFailed, false);
  assert.equal(result.saved.coverPath, "cover.png");
});

test("a failed create still fails, so nothing is reported as saved", async () => {
  const repository = { ...fakeRepository(true), create: async () => { throw new Error("sem acesso"); } };
  await assert.rejects(
    saveMemberEvent(repository, { areaId: "area", event: null, data, coverFile: null }),
    /sem acesso/
  );
});
