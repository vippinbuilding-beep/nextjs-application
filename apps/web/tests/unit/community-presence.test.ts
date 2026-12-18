import assert from "node:assert/strict";
import test from "node:test";
import {
  channelActivity,
  readPresence,
  resolvePresence,
} from "@vippin/core/domain/community-presence";
import type { CommunityPerson } from "@vippin/core/models/community";

const owner: CommunityPerson = { id: "1", name: "Zé", isOwner: true };
const ana: CommunityPerson = { id: "2", name: "Âna", isOwner: false };
const bia: CommunityPerson = { id: "3", name: "Bia", isOwner: false };
const people = new Map([owner, ana, bia].map((person) => [person.id, person]));
const channels = new Set(["geral"]);

test("multiple tabs count once, owner first then names in Portuguese", () => {
  const entries = readPresence({ 3: [{}], 2: [{}, {}], 1: [{ activity: "em #geral" }] });
  assert.deepEqual(
    resolvePresence(entries, people, channels).map((member) => member.name),
    ["Zé", "Âna", "Bia"]
  );
  assert.deepEqual(readPresence({}), []);
});

// Bug: a member tracked a forged payload (someone else's name, isOwner: true)
// and showed up in "Online agora" as the creator, with any name they chose.
test("name, photo and owner badge come from the server, never from the payload", () => {
  const forged = readPresence({
    2: [{ userId: "1", name: "Zé (criador)", isOwner: true, avatarUrl: "https://evil" }],
    "999": [{ name: "Intruso", isOwner: true }],
  });
  const online = resolvePresence(forged, people, channels);
  assert.deepEqual(online, [
    { userId: "2", name: "Âna", avatarPath: undefined, avatarUrl: undefined, isOwner: false, activity: undefined },
  ]);
});

test("activity is trimmed, capped and must be text", () => {
  const [long] = readPresence({ 2: [{ activity: `  vendo ${"x".repeat(200)} ` }] });
  assert.ok(long!.activity!.length <= 80);
  const [bad] = readPresence({ 2: [{ activity: { html: "<b>" } }] });
  assert.equal(bad!.activity, undefined);
});

// Bug: opening a plan-only channel told every member of the area its name
// ("em #mentoria-vip"), even those whose plan does not include it.
test("a plan-only channel never shares its name in presence", () => {
  assert.equal(channelActivity({ name: "geral" }), "em #geral");
  assert.equal(channelActivity({ name: "mentoria-vip", planIds: ["vip"] }), "na comunidade");
  const [member] = resolvePresence(
    readPresence({ 2: [{ activity: "em #mentoria-vip" }] }),
    people,
    channels
  );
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
  const me = { userId: "1" };
  const join = () => subscribeToAreaPresence("area", me, () => {});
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
