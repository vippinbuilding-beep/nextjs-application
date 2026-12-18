import { PRESENCE_HEARTBEAT_MS } from "@vippin/core/domain/community-presence";
import type { PresenceActivity, PresenceEntry } from "@vippin/core/models/community";
import { supabase } from "@vippin/supabase/client/client";
import { communityRepository } from "@vippin/supabase/factories/repository-factory";

type Listener = (online: PresenceEntry[]) => void;
type Handle = {
  unsubscribe: () => void;
  updateActivity: (activity: PresenceActivity | undefined) => void;
};

/** Waits a little so a burst of signals becomes one read. */
const REFRESH_DELAY_MS = 400;
/**
 * At most one read per 5 s: any member can send signals on the channel, so
 * without this a loop of `track` calls makes everyone online hit the database.
 */
export const PRESENCE_MIN_REFRESH_GAP_MS = 5_000;

/** A write that takes longer than this stops holding the queue. */
export const PRESENCE_WRITE_TIMEOUT_MS = 10_000;

const closing = new Map<string, Promise<unknown>>();
/**
 * One write queue per area, shared by every instance: the `leave` of a page
 * that is closing always lands before the first `touch` of the one that
 * replaces it (remount, StrictMode, coming back to the same area), and an
 * older activity never lands last.
 */
const writeQueues = new Map<string, Promise<unknown>>();

function enqueueWrite(areaId: string, write: () => Promise<unknown>): Promise<unknown> {
  // supabase-js RPCs have no timeout: a call stuck on a bad mobile network
  // must not hold every heartbeat (and the leave) behind it.
  const bounded = () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, PRESENCE_WRITE_TIMEOUT_MS);
    });
    return Promise.race([write(), timeout]).finally(() => clearTimeout(timer));
  };
  const next = (writeQueues.get(areaId) ?? Promise.resolve()).then(bounded).catch(() => {});
  writeQueues.set(areaId, next);
  void next.then(() => {
    if (writeQueues.get(areaId) === next) writeQueues.delete(areaId);
  });
  return next;
}
const areas = new Map<string, ReturnType<typeof openPresence>>();

/**
 * "Online agora" comes from the database (`area_presence`): the RPCs write
 * with auth.uid() and the list is read back from there. The Realtime channel
 * only says "something changed"; its key and payload are never trusted.
 */
function openPresence(areaId: string, activity: PresenceActivity | undefined) {
  const listeners = new Set<Listener>();
  const channel = supabase.channel(`area-presence:${areaId}`, { config: { private: true } });
  let current = activity;
  let online: PresenceEntry[] = [];
  let subscribed = false;
  let stopped = false;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let lastReadAt = -Infinity;

  const refresh = () => {
    if (stopped || refreshTimer) return;
    const wait = Math.max(REFRESH_DELAY_MS, lastReadAt + PRESENCE_MIN_REFRESH_GAP_MS - Date.now());
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined;
      lastReadAt = Date.now();
      void communityRepository
        .listPresence(areaId)
        .then((entries) => {
          if (stopped) return;
          online = entries;
          listeners.forEach((notify) => notify(entries));
        })
        .catch(() => {});
    }, wait);
  };

  // Writes go through the area queue: leaving always comes after the final
  // touch (a late touch would bring the row back for 90 s).
  const enqueue = (write: () => Promise<unknown>) => enqueueWrite(areaId, write);

  // One touch waits in the queue at a time: it reads `current` when it runs,
  // so more of them (heartbeats, route changes on a stuck network) would only
  // hold the queue longer, up to 10 s each.
  let touchQueued = false;

  // Tell the database first, then ping the others so they read the new list.
  const touch = () => {
    if (stopped || touchQueued) return;
    touchQueued = true;
    void enqueue(async () => {
      touchQueued = false;
      if (stopped) return;
      await communityRepository.touchPresence(areaId, current);
      if (stopped) {
        // It landed after we left (it outlived the 10 s timeout and the leave
        // already ran): leave again, unless the area is open again meanwhile.
        if (!areas.has(areaId)) void enqueue(() => communityRepository.leavePresence(areaId));
        return;
      }
      if (subscribed) void channel.track({ at: Date.now() });
      refresh();
    });
  };

  channel
    .on("presence", { event: "sync" }, refresh)
    .subscribe((status) => {
      subscribed = status === "SUBSCRIBED";
      if (subscribed) touch();
    });
  touch();
  // Keeps this page online and lets expired rows drop off the list.
  const heartbeat = setInterval(touch, PRESENCE_HEARTBEAT_MS);

  return {
    channel,
    listeners,
    online: () => online,
    updateActivity(next: PresenceActivity | undefined) {
      current = next;
      touch();
    },
    stop() {
      stopped = true;
      clearInterval(heartbeat);
      clearTimeout(refreshTimer);
      void enqueue(() => communityRepository.leavePresence(areaId));
    },
  };
}

export function subscribeToAreaPresence(
  areaId: string,
  activity: PresenceActivity | undefined,
  listener: Listener
): Handle {
  // The SDK reuses a topic until removeChannel finishes.
  const pending = closing.get(areaId);
  if (pending) {
    let active = true;
    let current = activity;
    let subscription: Handle | undefined;
    void pending.then(() => {
      if (active) subscription = subscribeToAreaPresence(areaId, current, listener);
    });
    return {
      unsubscribe() {
        active = false;
        subscription?.unsubscribe();
      },
      updateActivity(next) {
        current = next;
        subscription?.updateActivity(next);
      },
    };
  }

  let state = areas.get(areaId);
  if (!state) {
    state = openPresence(areaId, activity);
    areas.set(areaId, state);
  }
  const shared = state;
  const notify: Listener = (members) => listener(members);
  shared.listeners.add(notify);
  listener(shared.online());

  return {
    unsubscribe() {
      if (!shared.listeners.delete(notify) || shared.listeners.size) return;
      areas.delete(areaId);
      shared.stop();
      const removal = supabase.removeChannel(shared.channel).finally(() => {
        closing.delete(areaId);
      });
      closing.set(areaId, removal);
    },
    updateActivity(next) {
      if (shared.listeners.has(notify)) shared.updateActivity(next);
    },
  };
}
