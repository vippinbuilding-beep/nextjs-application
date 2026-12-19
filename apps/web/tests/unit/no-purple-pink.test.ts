import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Bug: o dono pediu tirar o roxo e o rosa da Vippin toda (anel de foco
// violeta, aurora lilás → rosa, gradientes rosa/roxo da área de membros).
// Este teste trava a volta dessas cores no código.
const ROOT = join(import.meta.dirname, "../../../..");
const DIRS = ["apps/web/src", "apps/dashboard/src", "packages/ui/src"];
const FORBIDDEN = [
  /#(8b5cf6|a78bfa|7c3aed|6d28d9|b49cff|ec4899|f472b6|c4b5fd|f9a8d4|9a54e2|f750ab|ff3ea5|fe5492|c456d9|7c6bb0|b45b8a)\b/i,
  /\b(violet|purple|pink|fuchsia)-\d{2,3}\b/,
  /rgb\(\s*(139 92 246|236 72 153)/,
];

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(tsx?|css)$/.test(name)) yield path;
  }
}

test("no purple or pink colors in the app", () => {
  const hits: string[] = [];
  for (const dir of DIRS) {
    for (const path of files(join(ROOT, dir))) {
      readFileSync(path, "utf8").split("\n").forEach((line, index) => {
        if (FORBIDDEN.some((pattern) => pattern.test(line))) hits.push(`${path}:${index + 1}`);
      });
    }
  }
  assert.deepEqual(hits, []);
});
