import assert from "node:assert/strict";
import { test } from "node:test";

import type { MemberEvent } from "@vippin/core/models/member-event";
import type { Recording, RecordingProgress } from "@vippin/core/models/recording";
import { buildHomeShowcase } from "@/lib/member-area/home-showcase";

const now = new Date("2026-12-19T12:00:00Z");
const empty = { now, recordings: [], events: [], progressList: [] };

function video(daysAgo: number, ratingAverage?: number): Recording {
  const id = String(daysAgo);
  return {
    id, slug: id, title: id, areaId: "area", creatorId: "creator",
    status: "ready", published: true, forSale: false, durationSeconds: 100,
    publishedAt: new Date(now.getTime() - daysAgo * 86_400_000),
    ratingAverage, ratingCount: ratingAverage ? 1 : 0, commentCount: 0,
    createdAt: now, updatedAt: now,
  };
}

function event(minutes: number): MemberEvent {
  const id = String(minutes);
  return {
    id, slug: id, title: id, areaId: "area", status: "scheduled",
    startsAt: new Date(now.getTime() + minutes * 60_000),
    durationMinutes: 60, createdAt: now, updatedAt: now,
  };
}

function progress(recordingId: string, completed = false): RecordingProgress {
  return { recordingId, completed, positionSeconds: 35, updatedAt: now };
}

test("empty area has no slides or shelves", () => {
  assert.deepEqual(buildHomeShowcase(empty), { hero: [], shelves: [] });
});

test("published videos appear newest first and stay new for seven days", () => {
  const recent = video(7);
  const old = video(8);
  const recordings = Object.freeze([old, { ...video(0), published: false }, recent]);
  const { hero, shelves } = buildHomeShowcase({ ...empty, recordings });
  assert.deepEqual(hero, [recent, old].map(recording => ({
    kind: "video", recording, progressPercent: null,
  })));
  assert.deepEqual(shelves, [{
    id: "recent", title: "Vídeos recentes", items: [
      { recording: recent, progressPercent: null, isNew: true },
      { recording: old, progressPercent: null, isNew: false },
    ],
  }]);
});

test("live or open event and nearest upcoming event precede three videos", () => {
  const recordings = [0, 1, 2, 3, 4].map(day => video(day));
  for (const live of [event(-10), event(10)]) {
    const next = event(90);
    const later = event(180);
    const events = Object.freeze([later, next, live]);
    const { hero, shelves } = buildHomeShowcase({ ...empty, events, recordings });
    assert.deepEqual(hero, [
      { kind: "event", event: live, live: true },
      { kind: "event", event: next, live: false },
      ...recordings.slice(0, 3).map(recording => ({ kind: "video", recording, progressPercent: null })),
    ]);
    assert.deepEqual(shelves[0], {
      id: "events", title: "Próximas lives", items: [
        { event: live, live: true }, { event: next, live: false }, { event: later, live: false },
      ],
    });
  }
});

test("ended and cancelled events are excluded everywhere", () => {
  assert.deepEqual(buildHomeShowcase({
    ...empty, events: [event(-120), { ...event(60), status: "cancelled" }],
  }), { hero: [], shelves: [] });
});

test("top rated requires three rated videos and ranks by average", () => {
  const recordings = [video(0), video(1, 3), video(2, 5)];
  assert.deepEqual(buildHomeShowcase({ ...empty, recordings }).shelves.map(s => s.id), ["recent"]);
  const { shelves } = buildHomeShowcase({ ...empty, recordings: [...recordings, video(3, 4)] });
  const top = shelves[1];
  assert.equal(top.id, "top-rated");
  assert.deepEqual(top.items.map(item => item.recording.ratingAverage), [5, 4, 3]);
});

test("all shelves keep their order and stop at twelve items", () => {
  const recordings = Array.from({ length: 14 }, (_, i) => video(i, 4));
  const { shelves } = buildHomeShowcase({
    now, recordings, events: recordings.map((_, i) => event(60 + i)),
    progressList: recordings.map(item => progress(item.id)),
  });
  assert.deepEqual(shelves.map(s => [s.id, s.items.length]), [
    ["continue", 12], ["events", 12], ["recent", 12], ["top-rated", 12],
  ]);
});

test("continue follows progress order, skipping completed and missing videos", () => {
  const recordings = [video(0), video(1), video(2)];
  const { hero, shelves } = buildHomeShowcase({
    ...empty, recordings,
    progressList: [progress("2"), progress("1", true), progress("missing"), progress("0")],
  });
  const first = shelves[0];
  assert.equal(first.id, "continue");
  assert.deepEqual(first.items.map(item => [item.recording.id, item.progressPercent]), [["2", 35], ["0", 35]]);
  assert.deepEqual(hero.map(slide => slide.kind === "video" && slide.progressPercent), [35, 100, 35]);
});
