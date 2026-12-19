import assert from "node:assert/strict";
import test from "node:test";
import { validateMediaUpload as validate, MEMBER_AREA_MEDIA_LIMITS as limits } from "@vippin/core/domain/member-area-media";

test("media limits include the last slot and exact byte caps", () => {
  for (const mime of limits.imageMimes) assert.equal(validate("image", mime, limits.imageMaxBytes, 9), null);
  assert.equal(validate("video", "video/mp4", limits.videoMaxBytes, 9), null);
  assert.ok(validate("image", "image/png", 1, 10));
  assert.ok(validate("image", "video/mp4", 1, 0));
  assert.ok(validate("video", "image/png", 1, 0));
  assert.ok(validate("file", "image/png", 1, 0));
  assert.ok(validate("video", "video/mp4", limits.videoMaxBytes + 1, 0));
  for (const size of [0, -1, NaN, 1.5, limits.imageMaxBytes + 1]) assert.ok(validate("image", "image/png", size, 0));
});

test("abandoned reservations eventually release slots without deleting completed uploads", async () => {
  // Bug: ten interrupted uploads permanently blocked the gallery after a reload.
  const { isExpiredMediaUpload } = await import("@vippin/core/domain/member-area-media");
  const now = Date.UTC(2026, 11, 18);
  const createdAt = new Date(now - 24 * 60 * 60 * 1000);
  assert.equal(isExpiredMediaUpload({ status: "uploading", createdAt }, now), true);
  assert.equal(isExpiredMediaUpload({ status: "ready", createdAt }, now), false);
  assert.equal(isExpiredMediaUpload({ status: "uploading", createdAt: new Date(now) }, now), false);
});
