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
  // Cinzas puxados para o roxo/azul (o painel escuro parecia roxo): agora neutros.
  /#(0b0b10|15151c|1a1a22|16161d|1e1e27|a3a3af|23232d|24242e|6c6c7a|b4b4bf|8b8b98|5b5b66|3a3a44|f2f2f7|f6f6f9|efeff4|e2e2ea|d4d4dc|e8e8ef)\b/i,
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
