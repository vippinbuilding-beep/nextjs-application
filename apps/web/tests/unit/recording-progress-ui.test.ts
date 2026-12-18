// "Continuar assistindo" on the member area home and progress on the cards.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  safeProgressPercent,
  safeResumePosition,
  selectContinueWatching,
} from "@/lib/recordings/progress";
import type { Recording, RecordingProgress } from "@vippin/core/models/recording";

const video = (id: string): Recording =>
  ({ id, slug: id, title: id, ratingCount: 0, commentCount: 0 }) as unknown as Recording;

const progress = (
  recordingId: string,
  positionSeconds: number,
  completed = false,
  durationSeconds: number | undefined = 600,
): RecordingProgress => ({
  recordingId,
  positionSeconds,
  durationSeconds,
  completed,
  updatedAt: new Date("2026-12-18T12:00:00Z"),
});

test("continue watching keeps the progress order and skips completed videos", () => {
  const list = selectContinueWatching(
    [video("a"), video("b"), video("c")],
    [progress("c", 100), progress("a", 600, true), progress("b", 50)],
  );
  assert.deepEqual(list.map((item) => item.id), ["c", "b"]);
});

test("continue watching ignores progress of videos no longer published", () => {
  const list = selectContinueWatching([video("a")], [progress("gone", 100), progress("a", 30)]);
  assert.deepEqual(list.map((item) => item.id), ["a"]);
});

test("continue watching respects the limit", () => {
  const ids = ["a", "b", "c", "d"];
  const list = selectContinueWatching(ids.map(video), ids.map((id) => progress(id, 60)), 2);
  assert.equal(list.length, 2);
});

test("no progress means no percent and no resume", () => {
  assert.equal(safeProgressPercent(undefined, 600), null);
  assert.equal(safeResumePosition(undefined, 600), null);
});

test("percent falls back to the video duration when the saved one is missing", () => {
  assert.equal(safeProgressPercent(progress("a", 300, false, undefined), 600), 50);
});

test("completed video shows 100% and does not resume", () => {
  assert.equal(safeProgressPercent(progress("a", 590, true), 600), 100);
  assert.equal(safeResumePosition(progress("a", 590, true), 600), null);
});
