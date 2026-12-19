// Pedido do dono (19/12): recortar as imagens antes de enviar (capas, logo, foto).
import { test } from "node:test";
import assert from "node:assert/strict";

import { canCropImage, clampCropOffset, cropOutputSize, cropSourceRect } from "@/lib/media/image-crop";

const wide = { width: 2000, height: 1000 };

test("zoom 1 with no offset takes the centered area of the frame's shape", () => {
  // 16:9 inside 2000x1000: full height, width 1000 * 16/9, centered.
  assert.deepEqual(cropSourceRect(wide, 16 / 9, 1, { x: 0, y: 0 }), { x: 111, y: 0, width: 1778, height: 1000 });
  // Square inside 2000x1000: 1000x1000 in the middle.
  assert.deepEqual(cropSourceRect(wide, 1, 1, { x: 0, y: 0 }), { x: 500, y: 0, width: 1000, height: 1000 });
});

test("zoom 2 takes half the area around the center", () => {
  assert.deepEqual(cropSourceRect(wide, 1, 2, { x: 0, y: 0 }), { x: 750, y: 250, width: 500, height: 500 });
});

test("dragging moves the cut, but never past the image edge", () => {
  // Frame width = 1; the square image at zoom 1 is 2 frames wide, so it moves up to 0.5 each way.
  assert.deepEqual(clampCropOffset(wide, 1, 1, { x: 5, y: 5 }), { x: 0.5, y: 0 });
  assert.deepEqual(clampCropOffset(wide, 1, 1, { x: -5, y: 0 }), { x: -0.5, y: 0 });
  // Offset +0.5 (image moved right) shows the left edge.
  assert.deepEqual(cropSourceRect(wide, 1, 1, { x: 0.5, y: 0 }), { x: 0, y: 0, width: 1000, height: 1000 });
});

test("output keeps the shape and is never bigger than the cut or the limit", () => {
  assert.deepEqual(cropOutputSize({ x: 0, y: 0, width: 1000, height: 1000 }, 1, 2000), { width: 1000, height: 1000 });
  assert.deepEqual(cropOutputSize({ x: 0, y: 0, width: 4000, height: 2250 }, 16 / 9, 1920), { width: 1920, height: 1080 });
});

test("GIF and non-images go through without cropping (a GIF would lose its animation)", () => {
  assert.equal(canCropImage("image/png"), true);
  assert.equal(canCropImage("image/jpeg"), true);
  assert.equal(canCropImage("image/webp"), true);
  assert.equal(canCropImage("image/gif"), false);
  assert.equal(canCropImage("video/mp4"), false);
});
