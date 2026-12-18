import assert from "node:assert/strict";
import test from "node:test";
import { mergePresence } from "@vippin/core/domain/community-presence";

test("multiple tabs count once, owner first then names in Portuguese", () => {
  const owner = { userId: "1", name: "Zé", isOwner: true };
  const ana = { userId: "2", name: "Âna", isOwner: false };
  const bia = { userId: "3", name: "Bia", isOwner: false };
  assert.deepEqual(mergePresence({ 3: [bia], 2: [ana, ana], 1: [owner] }), [owner, ana, bia]);
  assert.deepEqual(mergePresence({}), []);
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
  const me = { userId: "1", name: "Ana", isOwner: false };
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
