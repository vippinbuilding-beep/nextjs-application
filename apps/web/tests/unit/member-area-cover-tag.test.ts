import assert from "node:assert/strict";
import { test } from "node:test";
import { eventCoverTag, newestId, videoCoverTag } from "@/lib/member-area/cover-tag";

// Pedido do dono (19/12/2026): marcações estilo Netflix nas capas.
test("events: live wins, newest is recent, the rest coming soon", () => {
  assert.equal(eventCoverTag("live", true), "live");
  assert.equal(eventCoverTag("upcoming", true), "recent");
  assert.equal(eventCoverTag("upcoming", false), "soon");
  assert.equal(eventCoverTag("open", false), "soon");
  assert.equal(eventCoverTag("ended", false), null);
  assert.equal(eventCoverTag("cancelled", true), null);
  assert.equal(videoCoverTag(true), "recent");
  assert.equal(videoCoverTag(false), null);
});

test("newestId picks the latest date", () => {
  const items = [
    { id: "a", at: new Date("2026-12-01") },
    { id: "b", at: new Date("2026-12-10") },
    { id: "c", at: new Date("2026-12-05") },
  ];
  assert.equal(newestId(items, (i) => i.at), "b");
  assert.equal(newestId([], (i: { id: string; at: Date }) => i.at), null);
});
