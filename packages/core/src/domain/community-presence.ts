import type {
  CommunityChannel,
  CommunityPerson,
  CommunityPresenceMember,
} from "../models/community";

/**
 * What a browser tracks on the presence channel. Only the activity: the key is
 * the user id, and name, photo and owner badge come from the server, because
 * Realtime does not check either the key or the payload against the session.
 */
export interface PresencePayload {
  activity?: string;
}

/** One person online, as read from the channel (not yet checked). */
export interface PresenceEntry {
  userId: string;
  activity?: string;
}

export const PRESENCE_ACTIVITY_MAX_LENGTH = 80;
/** Shown instead of the name of a channel the viewer may not see. */
export const PRESENCE_HIDDEN_CHANNEL_ACTIVITY = "na comunidade";

/** Activity for a channel: a plan-only channel keeps its name private. */
export function channelActivity(channel: Pick<CommunityChannel, "name" | "planIds">): string {
  return channel.planIds?.length ? PRESENCE_HIDDEN_CHANNEL_ACTIVITY : `em #${channel.name}`;
}

function cleanActivity(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  return text.length > PRESENCE_ACTIVITY_MAX_LENGTH
    ? `${text.slice(0, PRESENCE_ACTIVITY_MAX_LENGTH - 1)}…`
    : text;
}

/** One entry per key (several tabs count once), with a cleaned activity. */
export function readPresence(state: Record<string, unknown[]>): PresenceEntry[] {
  const entries = new Map<string, PresenceEntry>();
  for (const [userId, sessions] of Object.entries(state)) {
    if (!Array.isArray(sessions) || sessions.length === 0) continue;
    let activity: string | undefined;
    for (const session of sessions) {
      const value = cleanActivity((session as PresencePayload | null)?.activity);
      if (value) activity = value;
    }
    entries.set(userId, { userId, activity });
  }
  return [...entries.values()];
}

/**
 * Online list with server data: keys that are not participants of the area
 * (missing from `people`) are dropped, and a channel the viewer does not see
 * never shows its name.
 */
export function resolvePresence(
  entries: PresenceEntry[],
  people: ReadonlyMap<string, CommunityPerson>,
  visibleChannelNames: ReadonlySet<string>
): CommunityPresenceMember[] {
  const members: CommunityPresenceMember[] = [];
  for (const entry of entries) {
    const person = people.get(entry.userId);
    if (!person) continue;
    let activity = entry.activity;
    if (activity?.startsWith("em #") && !visibleChannelNames.has(activity.slice(4))) {
      activity = PRESENCE_HIDDEN_CHANNEL_ACTIVITY;
    }
    members.push({
      userId: person.id,
      name: person.name,
      avatarPath: person.avatarPath,
      avatarUrl: person.avatarUrl,
      isOwner: person.isOwner,
      activity,
    });
  }
  return members.sort(
    (a, b) => Number(b.isOwner) - Number(a.isOwner) || a.name.localeCompare(b.name, "pt-BR")
  );
}
