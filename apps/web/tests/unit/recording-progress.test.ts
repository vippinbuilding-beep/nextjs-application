import assert from "node:assert/strict";
import test from "node:test";
import { progressPercent, resumePosition } from "@vippin/core/domain/recording-progress";

test("percentage rounds, clamps and respects completed rewatches", () => {
  assert.equal(progressPercent(2, 3, false), 67);
  assert.equal(progressPercent(7, undefined, false), null);
  assert.equal(progressPercent(7, 0, false), null);
  assert.equal(progressPercent(101, 100, false), 100);
  assert.equal(progressPercent(-1, 100, false), 0);
  assert.equal(progressPercent(5, 100, true), 100);
});

test("resume skips early, completed and final ten seconds", () => {
  assert.equal(resumePosition(4.9, 100, false), null);
  assert.equal(resumePosition(5, undefined, false), 5);
  assert.equal(resumePosition(5, 100, true), null);
  assert.equal(resumePosition(39.5, 50, false), 39.5);
  assert.equal(resumePosition(40, 50, false), null);
});
