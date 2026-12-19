// Pedido do dono (19/12): a área de membros volta a ser sempre escura
// (o modo claro foi testado e saiu).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { memberAreaClasses } from "@/components/community/shell/member-area-classes";

test("the shell keeps the member area dark whatever the site theme", () => {
  assert.deepEqual(memberAreaClasses(), ["dark", "member-area"]);
});

const css = readFileSync(new URL("../../../../packages/ui/src/styles/globals.css", import.meta.url), "utf8");

test("the member area defaults to light colors", () => {
  const light = css.match(/^\.member-area\s*\{([^}]+)\}/m)?.[1] ?? "";
  assert.match(light, /color-scheme:\s*light;/);
  assert.match(light, /--background:\s*#fafafa;/);
  assert.match(light, /--member-live:\s*#d70015;/);
  assert.equal(light.match(/--member-gradient-[1-6]:/g)?.length, 6);
});

test("dark colors apply to both the document and nested member surfaces", () => {
  const dark = css.match(/\.dark\.member-area,\s*\.dark \.member-area\s*\{([^}]+)\}/)?.[1] ?? "";
  assert.match(dark, /color-scheme:\s*dark;/);
  assert.match(dark, /--background:\s*#0a0a0b;/);
  assert.match(dark, /--member-live:\s*#ff453a;/);
  assert.equal(dark.match(/--member-gradient-[1-6]:/g)?.length, 6);
});
