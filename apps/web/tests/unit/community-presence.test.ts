import assert from "node:assert/strict";
import test from "node:test";
import {
  channelActivity,
  readPresenceRows,
  resolvePresence,
} from "@vippin/core/domain/community-presence";
import type { CommunityPerson } from "@vippin/core/models/community";

const owner: CommunityPerson = { id: "1", name: "Zé", isOwner: true };
const ana: CommunityPerson = { id: "2", name: "Âna", isOwner: false };
const bia: CommunityPerson = { id: "3", name: "Bia", isOwner: false };
const people = new Map([owner, ana, bia].map((person) => [person.id, person]));
const channels = new Set(["geral"]);
const videoId = "0b6f5f5e-8d0c-4a51-9c3a-2f1d2a3b4c5d";
const videos = new Map([[videoId, "Cor que conta história"]]);
// Shape of `list_area_presence`: one row per user, activity as stored.
const online = (state: Record<string, unknown[]>) =>
  resolvePresence(
    readPresenceRows(
      Object.entries(state).flatMap(([userId, sessions]) =>
        sessions.map((session) => ({
          user_id: userId,
          activity: (session as { activity?: unknown }).activity ?? null,
        }))
      )
    ),
    people,
    channels,
    videos
  );

test("multiple tabs count once, owner first then names in Portuguese", () => {
  assert.deepEqual(
    online({ 3: [{}], 2: [{}, {}], 1: [{ activity: { kind: "agenda" } }] }).map((m) => m.name),
    ["Zé", "Âna", "Bia"]
  );
  assert.deepEqual(readPresenceRows([]), []);
});

// Bug: a member tracked a forged payload (someone else's name, isOwner: true)
// and showed up in "Online agora" as the creator, with any name they chose.
test("name, photo and owner badge come from the server, never from the payload", () => {
  const members = online({
    2: [{ userId: "1", name: "Zé (criador)", isOwner: true, avatarUrl: "https://evil" }],
    "999": [{ name: "Intruso", isOwner: true }],
  });
  assert.deepEqual(members, [
    { userId: "2", name: "Âna", avatarPath: undefined, avatarUrl: undefined, isOwner: false, activity: undefined },
  ]);
});

// Bug: the activity was free text, so a member could join with the creator's
// key and show any sentence under the creator's real name and photo.
test("only activities the app generates are shown, never free text", () => {
  const [creator] = online({ 1: [{ activity: "promoção, me chama no WhatsApp 11 9..." }] });
  assert.equal(creator!.activity, undefined);
  for (const forged of [
    { kind: "custom", text: "promoção" },
    { kind: "video", videoId: "promoção, me chama" },
    { kind: "channel", channel: "x".repeat(200) },
    { kind: "toString" },
  ]) {
    assert.equal(online({ 1: [{ activity: forged }] })[0]!.activity, undefined);
  }
  const text = (activity: unknown) => online({ 1: [{ activity }] })[0]!.activity;
  assert.equal(text({ kind: "home" }), "no início");
  assert.equal(text({ kind: "agenda" }), "na agenda");
  assert.equal(text({ kind: "people" }), "em membros");
  assert.equal(text({ kind: "jobs" }), "nas vagas");
  assert.equal(text({ kind: "channel", channel: "geral" }), "em #geral");
  assert.equal(text({ kind: "video", videoId }), "vendo Cor que conta história");
  // A made-up or draft video id never shows a title.
  assert.equal(text({ kind: "video", videoId: "11111111-2222-4333-8444-555555555555" }), "vendo um vídeo");
});

// Bug: opening a plan-only channel told every member of the area its name
// ("em #mentoria-vip"), even those whose plan does not include it.
test("a plan-only channel never shares its name in presence", () => {
  assert.deepEqual(channelActivity({ name: "geral" }), { kind: "channel", channel: "geral" });
  assert.deepEqual(channelActivity({ name: "mentoria-vip", planIds: ["vip"] }), { kind: "community" });
  const [member] = online({ 2: [{ activity: { kind: "channel", channel: "mentoria-vip" } }] });
  assert.equal(member!.activity, "na comunidade");
});

// Bug: a quick remount reused a channel that was still closing.
test("a shared presence channel waits for teardown before reopening", async (t) => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test";
  const { supabase } = await import("@vippin/supabase/client/client");
  const { subscribeToAreaPresence } = await import("@/lib/community/presence");
  const closed = Promise.withResolvers<void>();
  const open = t.mock.method(supabase, "channel", () => ({
    on() { return this; },
    subscribe() {},
    presenceState() { return {}; },
  }));
  const remove = t.mock.method(supabase, "removeChannel", () => closed.promise);
  t.mock.method(supabase, "rpc", async () => ({ data: [], error: null }));
  const join = () => subscribeToAreaPresence("area", { kind: "home" }, () => {});
  const first = join();
  const second = join();
  first.unsubscribe();
  assert.equal(remove.mock.callCount(), 0);
  second.unsubscribe();
  const third = join();
  assert.equal(open.mock.callCount(), 1);
  closed.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(open.mock.callCount(), 2);
  third.unsubscribe();
});

// Bug: the online list came from the Realtime channel, whose key the browser
// picks, so a member could make the creator look online doing anything.
test("the online list comes from the database, never from the channel", async (t) => {
  const { supabase } = await import("@vippin/supabase/client/client");
  const { subscribeToAreaPresence } = await import("@/lib/community/presence");
  let sync: () => void = () => {};
  const tracked: unknown[] = [];
  t.mock.method(supabase, "channel", () => ({
    on(_type: string, _filter: unknown, callback: () => void) {
      sync = callback;
      return this;
    },
    subscribe(callback: (status: string) => void) {
      callback("SUBSCRIBED");
    },
    track(payload: unknown) {
      tracked.push(payload);
      return Promise.resolve("ok");
    },
    // A forged session: never read.
    presenceState() {
      return { 1: [{ activity: { kind: "agenda" } }] };
    },
  }));
  t.mock.method(supabase, "removeChannel", async () => "ok");
  const calls: { fn: string; args: unknown }[] = [];
  t.mock.method(supabase, "rpc", async (fn: string, args: unknown) => {
    calls.push({ fn, args });
    return fn === "list_area_presence"
      ? { data: [{ user_id: "2", activity: { kind: "people" } }], error: null }
      : { data: null, error: null };
  });
  const seen: unknown[] = [];
  const handle = subscribeToAreaPresence("forged-area", { kind: "home" }, (entries) => seen.push(entries));
  sync();
  await new Promise((resolve) => setTimeout(resolve, 500));

  // The browser only sends its activity; the database fills in who it is.
  const touch = calls.find((call) => call.fn === "touch_area_presence");
  assert.deepEqual(touch?.args, { p_area_id: "forged-area", p_activity: { kind: "home" } });
  assert.ok(tracked.every((payload) => !("activity" in (payload as object))));
  assert.deepEqual(seen.at(-1), [{ userId: "2", activity: { kind: "people" } }]);

  handle.unsubscribe();
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(calls.some((call) => call.fn === "leave_area_presence"));
});

// Bug: any member could send `track` in a loop and every page online read the
// presence list from the database every 400 ms.
test("signals on the channel cause at most one read every 5 s", async (t) => {
  const { supabase } = await import("@vippin/supabase/client/client");
  const { subscribeToAreaPresence, PRESENCE_MIN_REFRESH_GAP_MS } = await import(
    "@/lib/community/presence"
  );
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  let sync: () => void = () => {};
  t.mock.method(supabase, "channel", () => ({
    on(_type: string, _filter: unknown, callback: () => void) {
      sync = callback;
      return this;
    },
    subscribe() {},
    track: async () => "ok",
  }));
  t.mock.method(supabase, "removeChannel", async () => "ok");
  let reads = 0;
  t.mock.method(supabase, "rpc", async (fn: string) => {
    if (fn === "list_area_presence") reads += 1;
    return { data: [], error: null };
  });
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const handle = subscribeToAreaPresence("flood-area", undefined, () => {});
  await flush();

  // 100 forged signals spread over 5 s: one read for the first burst, one after the gap.
  for (let step = 0; step < 100; step += 1) {
    sync();
    t.mock.timers.tick(PRESENCE_MIN_REFRESH_GAP_MS / 100);
    await flush();
  }
  t.mock.timers.tick(PRESENCE_MIN_REFRESH_GAP_MS);
  await flush();
  assert.ok(reads <= 2, `expected at most 2 reads, got ${reads}`);
  assert.ok(reads >= 1);
  handle.unsubscribe();
});

// Bug: leaving the area sent `leave` while a `touch` was still on its way; when
// the delete landed first, the touch recreated the row and the person stayed
// "online" for 90 s.
test("leaving waits for the last touch, so it always lands last", async (t) => {
  const { supabase } = await import("@vippin/supabase/client/client");
  const { subscribeToAreaPresence } = await import("@/lib/community/presence");
  t.mock.method(supabase, "channel", () => ({
    on() { return this; },
    subscribe() {},
    track: async () => "ok",
  }));
  t.mock.method(supabase, "removeChannel", async () => "ok");
  const order: string[] = [];
  const slowTouch = Promise.withResolvers<void>();
  t.mock.method(supabase, "rpc", async (fn: string) => {
    if (fn === "touch_area_presence") {
      await slowTouch.promise;
      order.push("touch");
    } else if (fn === "leave_area_presence") {
      order.push("leave");
    }
    return { data: [], error: null };
  });
  const handle = subscribeToAreaPresence("race-area", { kind: "home" }, () => {});
  // The first touch is now on its way (waiting for the database).
  await new Promise((resolve) => setImmediate(resolve));
  handle.updateActivity({ kind: "agenda" });
  handle.unsubscribe();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(order, []);
  slowTouch.resolve();
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
  // The touch in flight lands, the queued one is dropped, and leave comes last
  // (a repeated leave is harmless).
  assert.equal(order[0], "touch");
  assert.equal(order.filter((call) => call === "touch").length, 1);
  assert.equal(order.at(-1), "leave");
});

// Bug: each instance had its own write queue. On a remount, the first touch of
// the new instance could reach the database before the old instance's leave,
// and the leave then deleted the new row: the person vanished for 30 s.
test("a remount never lets the old leave delete the new presence", async (t) => {
  const { supabase } = await import("@vippin/supabase/client/client");
  const { subscribeToAreaPresence } = await import("@/lib/community/presence");
  t.mock.method(supabase, "channel", () => ({
    on() { return this; },
    subscribe() {},
    track: async () => "ok",
  }));
  t.mock.method(supabase, "removeChannel", async () => "ok");
  const order: string[] = [];
  const slowTouch = Promise.withResolvers<void>();
  let touches = 0;
  t.mock.method(supabase, "rpc", async (fn: string) => {
    if (fn === "touch_area_presence") {
      touches += 1;
      if (touches === 1) await slowTouch.promise;
      order.push(`touch-${touches}`);
    } else if (fn === "leave_area_presence") {
      order.push("leave");
    }
    return { data: [], error: null };
  });
  const flush = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  const first = subscribeToAreaPresence("remount-area", { kind: "home" }, () => {});
  await flush();
  first.unsubscribe();
  // Same area again while the old touch is still on its way.
  const second = subscribeToAreaPresence("remount-area", { kind: "home" }, () => {});
  await flush();
  slowTouch.resolve();
  await flush();
  assert.deepEqual(order, ["touch-1", "leave", "touch-2"]);
  second.unsubscribe();
  await flush();
});

// Bug: a touch stuck on a bad network held the whole queue: every heartbeat
// and the leave waited forever, and the person dropped off while still there.
test("a stuck write stops holding the queue after the timeout", async (t) => {
  const { supabase } = await import("@vippin/supabase/client/client");
  const { subscribeToAreaPresence, PRESENCE_WRITE_TIMEOUT_MS } = await import(
    "@/lib/community/presence"
  );
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  t.mock.method(supabase, "channel", () => ({
    on() { return this; },
    subscribe() {},
    track: async () => "ok",
  }));
  t.mock.method(supabase, "removeChannel", async () => "ok");
  const calls: string[] = [];
  let touches = 0;
  t.mock.method(supabase, "rpc", (fn: string) => {
    calls.push(fn);
    if (fn === "touch_area_presence" && (touches += 1) === 1) return new Promise(() => {});
    return Promise.resolve({ data: [], error: null });
  });
  const flush = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  const handle = subscribeToAreaPresence("stuck-area", { kind: "home" }, () => {});
  await flush();
  handle.unsubscribe();
  await flush();
  assert.ok(!calls.includes("leave_area_presence"), "leave waits for the stuck touch first");
  t.mock.timers.tick(PRESENCE_WRITE_TIMEOUT_MS);
  await flush();
  assert.ok(calls.includes("leave_area_presence"), "leave goes out after the timeout");
});

// Bug: the 10 s timeout only freed the queue; the stuck touch kept going. The
// leave ran, then the late touch reached the database and brought the row
// back, so the person stayed "online" after leaving.
test("a touch that lands after the leave is undone", async (t) => {
  const { supabase } = await import("@vippin/supabase/client/client");
  const { subscribeToAreaPresence, PRESENCE_WRITE_TIMEOUT_MS } = await import(
    "@/lib/community/presence"
  );
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  t.mock.method(supabase, "channel", () => ({
    on() { return this; },
    subscribe() {},
    track: async () => "ok",
  }));
  t.mock.method(supabase, "removeChannel", async () => "ok");
  const order: string[] = [];
  const lateTouch = Promise.withResolvers<void>();
  let touches = 0;
  t.mock.method(supabase, "rpc", async (fn: string) => {
    if (fn === "touch_area_presence") {
      if ((touches += 1) === 1) await lateTouch.promise;
      order.push("touch");
    } else if (fn === "leave_area_presence") {
      order.push("leave");
    }
    return { data: [], error: null };
  });
  const flush = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  const handle = subscribeToAreaPresence("late-area", { kind: "home" }, () => {});
  await flush();
  handle.unsubscribe();
  t.mock.timers.tick(PRESENCE_WRITE_TIMEOUT_MS);
  await flush();
  assert.deepEqual(order, ["leave"], "the leave ran after the timeout");
  lateTouch.resolve();
  await flush();
  assert.deepEqual(order, ["leave", "touch", "leave"], "the late touch is undone");
});

// Bug: every heartbeat and route change queued one more touch. With the
// network stuck, six channel changes meant a minute before the leave ran.
test("only one touch waits in the queue at a time", async (t) => {
  const { supabase } = await import("@vippin/supabase/client/client");
  const { subscribeToAreaPresence } = await import("@/lib/community/presence");
  t.mock.method(supabase, "channel", () => ({
    on() { return this; },
    subscribe() {},
    track: async () => "ok",
  }));
  t.mock.method(supabase, "removeChannel", async () => "ok");
  const stuck = Promise.withResolvers<void>();
  const touched: unknown[] = [];
  t.mock.method(supabase, "rpc", async (fn: string, args: { p_activity?: unknown }) => {
    if (fn === "touch_area_presence") {
      touched.push(args.p_activity);
      if (touched.length === 1) await stuck.promise;
    }
    return { data: [], error: null };
  });
  const flush = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  const handle = subscribeToAreaPresence("coalesce-area", { kind: "home" }, () => {});
  await flush();
  for (const channel of ["a", "b", "c", "d", "e", "f"]) {
    handle.updateActivity({ kind: "channel", channel });
  }
  stuck.resolve();
  await flush();
  // The stuck first touch, then a single one with the latest activity.
  assert.deepEqual(touched, [{ kind: "home" }, { kind: "channel", channel: "f" }]);
  handle.unsubscribe();
  await flush();
});
