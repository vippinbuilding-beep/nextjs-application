// "Continuar assistindo" on the member area home and progress on the cards.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  mergeProgressLists,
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

// Bug: a late answer of listMyProgress replaced the whole list, bringing back
// an older position over what the page had just saved while playing.
test("server progress never overwrites a newer local position", () => {
  const at = (iso: string) => new Date(iso);
  const server: RecordingProgress[] = [
    { recordingId: "a", positionSeconds: 300, durationSeconds: 600, completed: false, updatedAt: at("2026-12-17T10:00:00Z") },
    { recordingId: "b", positionSeconds: 590, durationSeconds: 600, completed: true, updatedAt: at("2026-12-16T10:00:00Z") },
  ];
  const local: RecordingProgress[] = [
    { recordingId: "a", positionSeconds: 12, durationSeconds: 600, completed: false, updatedAt: at("2026-12-18T10:00:00Z") },
    { recordingId: "b", positionSeconds: 5, durationSeconds: 600, completed: false, updatedAt: at("2026-12-18T09:00:00Z") },
  ];
  const merged = mergeProgressLists(server, local);
  assert.deepEqual(merged.map((item) => [item.recordingId, item.positionSeconds]), [["a", 12], ["b", 5]]);
  // Watched to the end stays true even when rewatching from the start.
  assert.equal(merged.find((item) => item.recordingId === "b")!.completed, true);
});

// Bug: the merge compared the browser clock with the database clock. With the
// phone 3 minutes behind, the late server answer still won and brought back
// the old position.
test("what this page saved wins even when the device clock is behind", () => {
  const server: RecordingProgress[] = [
    { recordingId: "a", positionSeconds: 300, durationSeconds: 600, completed: false, updatedAt: new Date("2026-12-18T10:00:00Z") },
    { recordingId: "c", positionSeconds: 40, durationSeconds: 600, completed: false, updatedAt: new Date("2026-12-17T10:00:00Z") },
  ];
  const local: RecordingProgress[] = [
    // Saved just now, but the device clock reads 3 minutes earlier.
    { recordingId: "a", positionSeconds: 12, durationSeconds: 600, completed: false, updatedAt: new Date("2026-12-18T09:57:10Z") },
  ];
  const merged = mergeProgressLists(server, local);
  assert.deepEqual(merged.map((item) => [item.recordingId, item.positionSeconds]), [["a", 12], ["c", 40]]);
});
