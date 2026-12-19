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
    id: "recent", title: "Últimos encontros", items: [
      { recording: recent, progressPercent: null, isNew: true },
      { recording: old, progressPercent: null, isNew: false },
    ],
  }]);
});

// Pedido do dono (19/12/2026), estilo Apple TV: o último vídeo em destaque,
// os próximos encontros logo em seguida e os últimos encontros embaixo.
test("the latest video leads the hero; a live event goes before it", () => {
  const recordings = [0, 1, 2, 3, 4, 5].map(day => video(day));
  for (const live of [event(-10), event(10)]) {
    const next = event(90);
    const later = event(180);
    const events = Object.freeze([later, next, live]);
    const { hero, shelves } = buildHomeShowcase({ ...empty, events, recordings });
    assert.deepEqual(hero, [
      { kind: "event", event: live, live: true },
      ...recordings.slice(0, 4).map(recording => ({ kind: "video", recording, progressPercent: null })),
    ]);
    assert.deepEqual(shelves.map(s => s.id), ["events", "recent"]);
    assert.deepEqual(shelves[0], {
      id: "events", title: "Próximos encontros", items: [
        { event: live, live: true }, { event: next, live: false }, { event: later, live: false },
      ],
    });
  }
});

test("without a live event the hero is only videos; without videos it shows the next event", () => {
  const recordings = [video(0), video(1)];
  const next = event(90);
  assert.deepEqual(buildHomeShowcase({ ...empty, events: [next], recordings }).hero.map(s => s.kind), ["video", "video"]);
  assert.deepEqual(buildHomeShowcase({ ...empty, events: [next] }).hero, [{ kind: "event", event: next, live: false }]);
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
    ["events", 12], ["recent", 12], ["continue", 12], ["top-rated", 12],
  ]);
});

test("continue follows progress order, skipping completed and missing videos", () => {
  const recordings = [video(0), video(1), video(2)];
  const { hero, shelves } = buildHomeShowcase({
    ...empty, recordings,
    progressList: [progress("2"), progress("1", true), progress("missing"), progress("0")],
  });
  assert.deepEqual(shelves.map(s => s.id), ["recent", "continue"]);
  const first = shelves[1];
  assert.equal(first.id, "continue");
  assert.deepEqual(first.items.map(item => [item.recording.id, item.progressPercent]), [["2", 35], ["0", 35]]);
  assert.deepEqual(hero.map(slide => slide.kind === "video" && slide.progressPercent), [35, 100, 35]);
});

// Casos de borda da vitrine do Início.
test("with a live event and no videos the hero shows the live one, then the next", () => {
  const live = event(-5);
  const next = event(120);
  assert.deepEqual(buildHomeShowcase({ ...empty, events: [next, live] }).hero, [
    { kind: "event", event: live, live: true },
    { kind: "event", event: next, live: false },
  ]);
});

test("the hero stops at five slides", () => {
  const recordings = Array.from({ length: 9 }, (_, i) => video(i));
  const { hero } = buildHomeShowcase({ ...empty, recordings });
  assert.deepEqual(hero.map(slide => slide.kind === "video" && slide.recording.id), ["0", "1", "2", "3", "4"]);
});

test("only the earliest live event leads the hero", () => {
  const first = event(-30);
  const second = event(5);
  const { hero, shelves } = buildHomeShowcase({ ...empty, events: [second, first], recordings: [video(0)] });
  assert.deepEqual(hero.map(slide => slide.kind === "event" ? slide.event.id : slide.recording.id), ["-30", "0"]);
  assert.deepEqual(shelves[0].items.map(item => "event" in item && [item.event.id, item.live]), [
    ["-30", true], ["5", true],
  ]);
});

// "Ao vivo" vale a partir de 15 min antes (sala aberta) até o fim do encontro.
test("live window: opens 15 minutes before and ends exactly at the end time", () => {
  const phases = [event(16), event(15), event(0), event(-59), event(-60)].map(item => {
    const shelf = buildHomeShowcase({ ...empty, events: [item] }).shelves[0];
    return shelf ? shelf.items.map(entry => "live" in entry && entry.live) : [];
  });
  assert.deepEqual(phases, [[false], [true], [true], [true], []]);
});

test("videos without a date go last and are never new; future dates are not new", () => {
  const undated = { ...video(30), id: "undated", publishedAt: undefined };
  const future = { ...video(-2), id: "future" };
  const { shelves } = buildHomeShowcase({ ...empty, recordings: [undated, video(1), future] });
  assert.deepEqual(shelves[0].items.map(item => "recording" in item && [item.recording.id, item.isNew]), [
    ["future", false], ["1", true], ["undated", false],
  ]);
});

test("videos never opened have no progress and no continue shelf", () => {
  const recordings = [video(0), video(1)];
  const { hero, shelves } = buildHomeShowcase({ ...empty, recordings });
  assert.ok(hero.every(slide => slide.kind === "video" && slide.progressPercent === null));
  assert.deepEqual(shelves.map(s => s.id), ["recent"]);
  assert.ok(shelves[0].items.every(item => "progressPercent" in item && item.progressPercent === null));
});

test("progress without a known duration shows no percentage but still continues", () => {
  const recording = { ...video(0), durationSeconds: undefined };
  const { shelves } = buildHomeShowcase({ ...empty, recordings: [recording], progressList: [progress("0")] });
  const continueShelf = shelves.find(s => s.id === "continue");
  assert.deepEqual(continueShelf?.items.map(item => "progressPercent" in item && item.progressPercent), [null]);
});

test("unpublished videos never reach continue or top rated", () => {
  const hidden = { ...video(0, 5), published: false };
  const recordings = [hidden, video(1, 4), video(2, 3), video(3, 2)];
  const { hero, shelves } = buildHomeShowcase({ ...empty, recordings, progressList: [progress("0")] });
  assert.ok(hero.every(slide => slide.kind === "video" && slide.recording.id !== "0"));
  assert.deepEqual(shelves.map(s => s.id), ["recent", "top-rated"]);
  assert.deepEqual(shelves[1].items.map(item => "recording" in item && item.recording.id), ["1", "2", "3"]);
});

test("top rated ignores unrated videos and keeps newest first on ties", () => {
  const noAverage = { ...video(4), ratingCount: 2, ratingAverage: undefined };
  const recordings = [video(0), video(1, 4), video(2, 4), video(3, 5), noAverage];
  const top = buildHomeShowcase({ ...empty, recordings }).shelves.find(s => s.id === "top-rated");
  assert.deepEqual(top?.items.map(item => "recording" in item && item.recording.id), ["3", "1", "2", "4"]);
});
