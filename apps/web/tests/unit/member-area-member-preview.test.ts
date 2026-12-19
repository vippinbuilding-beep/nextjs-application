import assert from "node:assert/strict";
import { test } from "node:test";
import { effectiveIsOwner, memberPreviewStorageKey, readMemberPreview } from "@/lib/member-area/member-preview";

// Pedido do dono (19/12/2026): o criador vê a própria área como um membro vê.
test("member preview hides owner tools only for the real owner", () => {
  assert.equal(effectiveIsOwner(true, false), true);
  assert.equal(effectiveIsOwner(true, true), false);
  assert.equal(effectiveIsOwner(false, false), false);
  assert.equal(effectiveIsOwner(false, true), false);
});

test("member preview flag is per area and safe without storage", () => {
  const store = new Map([[memberPreviewStorageKey("a"), "1"]]);
  const storage = { getItem: (key: string) => store.get(key) ?? null };
  assert.equal(readMemberPreview(storage, "a"), true);
  assert.equal(readMemberPreview(storage, "b"), false);
  assert.equal(readMemberPreview(undefined, "a"), false);
  assert.equal(readMemberPreview({ getItem: () => { throw new Error("blocked"); } }, "a"), false);
});

test("only the stored value 1 turns the member preview on", () => {
  assert.equal(memberPreviewStorageKey("area-1"), "vippin:member-preview:area-1");
  for (const value of ["0", "true", "", " 1", null]) {
    assert.equal(readMemberPreview({ getItem: () => value }, "area-1"), false, String(value));
  }
});
