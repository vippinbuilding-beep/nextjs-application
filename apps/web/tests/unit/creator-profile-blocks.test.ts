import assert from "node:assert/strict";
import test from "node:test";

import { areaCallToAction, getCreatorProfileBlocks } from "../../src/components/profile/creator-profile-blocks.ts";

test("visitors see the published area without an empty feed", () => {
  assert.deepEqual(getCreatorProfileBlocks("active", 0, 0, false), {
    showArea: true, showFeed: false, showInvite: false,
  });
});

test("only owners get an invitation when the feed is empty", () => {
  for (const owner of [true, false]) {
    assert.deepEqual(getCreatorProfileBlocks("draft", 0, 0, owner), {
      showArea: false, showFeed: false, showInvite: owner,
    });
  }
});

test("either links or products replace the invitation", () => {
  for (const count of [0, 1]) {
    assert.deepEqual(getCreatorProfileBlocks(undefined, count, 1 - count, true), {
      showArea: false, showFeed: true, showInvite: false,
    });
  }
});

// Bug (revisão 19/12): o perfil chamava para "Assinar" até quem já era
// membro ativo e o próprio dono da área.
test("only visitors without access are invited to subscribe", () => {
  assert.equal(areaCallToAction("R$ 29,90", false), "Assinar a partir de R$ 29,90/mês");
  assert.equal(areaCallToAction("R$ 29,90", true), "Entrar na área");
  assert.equal(areaCallToAction(null, false), "Entrar na área");
});
