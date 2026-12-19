import assert from "node:assert/strict";
import { test } from "node:test";

// Reforço (auditoria do PR #59): a rota de imagem da área só serve imagem raster,
// mesmo se a lista de tipos do bucket mudar um dia (SVG/HTML rodaria script).
test("area image route serves raster images only", async () => {
  const { servedImageType } = await import("@/lib/member-area/area-image-response");
  assert.equal(servedImageType("image/png", null), "image/png");
  assert.equal(servedImageType("IMAGE/WEBP; charset=x", null), "image/webp");
  assert.equal(servedImageType(null, "image/gif"), "image/gif");
  assert.equal(servedImageType(null, null), "image/jpeg");
  assert.equal(servedImageType("image/svg+xml", null), null);
  assert.equal(servedImageType("text/html", "image/png"), null);
});
