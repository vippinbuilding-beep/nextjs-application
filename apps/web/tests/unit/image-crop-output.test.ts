// Bug (revisão 19/12): o recorte saía rotulado image/webp com bytes PNG no
// Safari (sem encoder WebP) e podia passar do limite de tamanho, porque o
// seletor só validava o arquivo original.
import { test } from "node:test";
import assert from "node:assert/strict";

import { croppedFileName, pickCropResult } from "@/lib/media/image-crop";

test("the file name follows the type the browser really encoded", () => {
  assert.equal(croppedFileName("capa.webp", "image/png"), "capa.png");
  assert.equal(croppedFileName("foto.final.JPEG", "image/jpeg"), "foto.final.jpg");
  assert.equal(croppedFileName("sem-extensao", "image/webp"), "sem-extensao.webp");
});

test("a crop bigger than the validated original is never uploaded", () => {
  const original = 3_000_000;
  assert.equal(pickCropResult(original, { size: 1_200_000, type: "image/webp" }, false), "use");
  // Safari fell back to a huge PNG: try JPEG first.
  assert.equal(pickCropResult(original, { size: 5_500_000, type: "image/png" }, false), "retry-jpeg");
  // Still bigger even as JPEG: keep the original, which already passed the size check.
  assert.equal(pickCropResult(original, { size: 3_100_000, type: "image/jpeg" }, true), "keep-original");
});
