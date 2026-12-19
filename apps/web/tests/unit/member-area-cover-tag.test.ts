import assert from "node:assert/strict";
import { test } from "node:test";
import { eventCoverTag, newestId, videoCoverTag } from "@/lib/member-area/cover-tag";

// Pedido do dono (19/12/2026): marcações estilo Netflix nas capas.
test("events: live wins, newest is recent, the rest coming soon", () => {
  assert.equal(eventCoverTag("live", true), "live");
  // Bug: o próximo evento mais novo saía "Recente"; o que ainda vai acontecer é "Em breve".
  assert.equal(eventCoverTag("upcoming", true), "soon");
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

test("cover tag labels in pt-BR", async () => {
  const { COVER_TAG_LABEL } = await import("@/lib/member-area/cover-tag");
  assert.deepEqual(COVER_TAG_LABEL, { live: "Ao vivo", soon: "Em breve", recent: "Recente" });
});

test("event tags: live always wins, cancelled never tagged, ended only when newest", () => {
  assert.equal(eventCoverTag("live", false), "live");
  assert.equal(eventCoverTag("open", true), "soon");
  assert.equal(eventCoverTag("ended", true), "recent");
  assert.equal(eventCoverTag("cancelled", false), null);
});

test("newestId keeps the first item on a tie and works with one item", () => {
  const at = new Date("2026-12-10");
  assert.equal(newestId([{ id: "a", at }, { id: "b", at: new Date(at) }], (i) => i.at), "a");
  assert.equal(newestId([{ id: "only", at }], (i) => i.at), "only");
});

// Bug: com uma data inválida no primeiro item, `date(item) > NaN` nunca é
// verdadeiro e o item inválido vence sempre (cover-tag.ts, linha 18).
test("newestId ignores an invalid date", () => {
  const items = [{ id: "bad", at: new Date("invalid") }, { id: "good", at: new Date("2026-12-10") }];
  assert.equal(newestId(items, (i) => i.at), "good");
});
