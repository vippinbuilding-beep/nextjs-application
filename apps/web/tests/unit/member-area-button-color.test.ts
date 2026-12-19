// Pedido do dono (19/12): o criador escolhe a cor dos botões da área de membros.
import { test } from "node:test";
import assert from "node:assert/strict";

import { buttonColorStyle, normalizeButtonColor } from "@vippin/core/domain/member-area";

test("button color accepts only #rrggbb and saves it in lowercase", () => {
  assert.equal(normalizeButtonColor("#22C55E"), "#22c55e");
  assert.equal(normalizeButtonColor(" #22c55e "), "#22c55e");
  for (const bad of ["", "22c55e", "#fff", "#22c55g", "red", "url(x)", null, undefined]) {
    assert.equal(normalizeButtonColor(bad), null);
  }
});

test("no color keeps the default yellow", () => {
  assert.equal(buttonColorStyle(undefined), undefined);
  assert.equal(buttonColorStyle("bad"), undefined);
});

test("text on the button stays readable: dark on light colors, white on dark ones", () => {
  assert.deepEqual(buttonColorStyle("#ffe502"), { "--primary": "#ffe502", "--primary-foreground": "#161616" });
  assert.deepEqual(buttonColorStyle("#1d4ed8"), { "--primary": "#1d4ed8", "--primary-foreground": "#ffffff" });
  assert.deepEqual(buttonColorStyle("#000000"), { "--primary": "#000000", "--primary-foreground": "#ffffff" });
});
