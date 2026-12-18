import {
  readPresence,
  type PresenceActivity,
  type PresenceEntry,
  type PresencePayload,
} from "@vippin/core/domain/community-presence";
import { supabase } from "@vippin/supabase/client/client";

type Listener = (online: PresenceEntry[]) => void;
/** Who is joining: the id is the presence key, only the activity is tracked. */
export type PresenceSelf = PresenceEntry;
const closing = new Map<string, Promise<unknown>>();
const areas = new Map<string, ReturnType<typeof openPresence>>();

function openPresence(areaId: string, me: PresenceSelf) {
  const listeners = new Set<Listener>();
  const channel = supabase.channel(`area-presence:${areaId}`, {
    config: { private: true, presence: { key: me.userId } },
  });
  let current: PresencePayload = { activity: me.activity };
  let subscribed = false;
  // Name, photo and owner badge are never sent: viewers take them from the server.
  const online = () => readPresence(channel.presenceState<PresencePayload>());

  channel.on("presence", { event: "sync" }, () => {
    const members = online();
    listeners.forEach((notify) => notify(members));
  }).subscribe((status) => {
    subscribed = status === "SUBSCRIBED";
    if (subscribed && listeners.size) void channel.track(current);
  });

  return {
    channel, listeners, online,
    updateActivity(activity: PresenceActivity | undefined) {
      current = { activity };
      if (subscribed) void channel.track(current);
    },
  };
}

export function subscribeToAreaPresence(
  areaId: string,
  me: PresenceSelf,
  listener: Listener
): { unsubscribe: () => void; updateActivity: (activity: PresenceActivity | undefined) => void } {
  // The SDK reuses a topic until removeChannel finishes.
  const pending = closing.get(areaId);
  if (pending) {
    let active = true;
    let current = me;
    let subscription: ReturnType<typeof subscribeToAreaPresence> | undefined;
    void pending.then(() => {
      if (active) subscription = subscribeToAreaPresence(areaId, current, listener);
    });
    return {
      unsubscribe() {
        active = false;
        subscription?.unsubscribe();
      },
      updateActivity(activity) {
        current = { ...current, activity };
        subscription?.updateActivity(activity);
      },
    };
  }

  let state = areas.get(areaId);
  if (!state) {
    state = openPresence(areaId, me);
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
      const removal = supabase.removeChannel(shared.channel).finally(() => {
        closing.delete(areaId);
      });
      closing.set(areaId, removal);
    },
    updateActivity(activity) {
      if (shared.listeners.has(notify)) shared.updateActivity(activity);
    },
  };
}
