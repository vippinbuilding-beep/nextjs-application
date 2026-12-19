import type {
  CommunityChannel,
  CommunityPerson,
  CommunityPresenceMember,
  PresenceActivity,
  PresenceEntry,
} from "../models/community";

export type { PresenceActivity, PresenceEntry };

/** How often an open page tells the database it is still there. */
export const PRESENCE_HEARTBEAT_MS = 30_000;

const PLACE_TEXT = {
  home: "no início",
  agenda: "na agenda",
  people: "em membros",
  jobs: "nas vagas",
  community: "na comunidade",
} as const;

const CHANNEL_NAME_MAX_LENGTH = 80;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Activity for a channel: a plan-only channel keeps its name private. */
export function channelActivity(channel: Pick<CommunityChannel, "name" | "planIds">): PresenceActivity {
  return channel.planIds?.length
    ? { kind: "community" }
    : { kind: "channel", channel: channel.name };
}

/**
 * Only the shapes the app sends; anything else is dropped. The database checks
 * the same shapes (`area_presence_activity_format`).
 */
export function parsePresenceActivity(value: unknown): PresenceActivity | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { kind, channel, videoId } = value as Record<string, unknown>;
  if (typeof kind !== "string") return undefined;
  if (Object.hasOwn(PLACE_TEXT, kind)) return { kind: kind as keyof typeof PLACE_TEXT };
  if (kind === "channel" && typeof channel === "string" && channel.length > 0
    && channel.length <= CHANNEL_NAME_MAX_LENGTH) {
    return { kind, channel };
  }
  if (kind === "video" && typeof videoId === "string" && UUID_PATTERN.test(videoId)) {
    return { kind, videoId };
  }
  return undefined;
}

/** Rows of `list_area_presence`: one entry per user, with a checked activity. */
export function readPresenceRows(rows: { user_id: string; activity: unknown }[]): PresenceEntry[] {
  const entries = new Map<string, PresenceEntry>();
  for (const row of rows) {
    if (typeof row.user_id !== "string") continue;
    entries.set(row.user_id, { userId: row.user_id, activity: parsePresenceActivity(row.activity) });
  }
  return [...entries.values()];
}

/**
 * Text the viewer shows. A channel they do not see never shows its name, and a
 * video shows only the title of a published video of the area.
 */
export function describePresenceActivity(
  activity: PresenceActivity | undefined,
  visibleChannelNames: ReadonlySet<string>,
  videoTitles: ReadonlyMap<string, string>
): string | undefined {
  if (!activity) return undefined;
  switch (activity.kind) {
    case "channel":
      return visibleChannelNames.has(activity.channel)
        ? `em #${activity.channel}`
        : PLACE_TEXT.community;
    case "video": {
      const title = videoTitles.get(activity.videoId);
      return title ? `vendo ${title}` : "vendo um vídeo";
    }
    default:
      return PLACE_TEXT[activity.kind];
  }
}

/** Video ids in the entries whose title the viewer does not have yet. */
export function missingPresenceVideoIds(
  entries: PresenceEntry[],
  videoTitles: ReadonlyMap<string, string>
): string[] {
  const ids = new Set<string>();
  for (const { activity } of entries) {
    if (activity?.kind === "video" && !videoTitles.has(activity.videoId)) ids.add(activity.videoId);
  }
  return [...ids];
}

/**
 * Online list with server data: keys that are not participants of the area
 * (missing from `people`) are dropped, and the activity text is built here.
 */
export function resolvePresence(
  entries: PresenceEntry[],
  people: ReadonlyMap<string, CommunityPerson>,
  visibleChannelNames: ReadonlySet<string>,
  videoTitles: ReadonlyMap<string, string>
): CommunityPresenceMember[] {
  const members: CommunityPresenceMember[] = [];
  for (const entry of entries) {
    const person = people.get(entry.userId);
    if (!person) continue;
    members.push({
      userId: person.id,
      name: person.name,
      avatarPath: person.avatarPath,
      avatarUrl: person.avatarUrl,
      isOwner: person.isOwner,
      activity: describePresenceActivity(entry.activity, visibleChannelNames, videoTitles),
    });
  }
  return members.sort(
    (a, b) => Number(b.isOwner) - Number(a.isOwner) || a.name.localeCompare(b.name, "pt-BR")
  );
}
