import type { CommunityPresenceMember } from "@vippin/core/models/community";

/**
 * "Online agora" of a member area: Supabase Realtime Presence on a private
 * channel (`area-presence:{areaId}`) that only the owner and active members can
 * join (Realtime Authorization policy on `realtime.messages`).
 * Contract of the member area backend (18/12); implemented by Codex.
 *
 * Tracks `me` while subscribed and calls `listener` with everyone online
 * (one entry per user, me included). Returns unsubscribe. `updateActivity`
 * changes what `me` is doing without resubscribing.
 */
export function subscribeToAreaPresence(
  _areaId: string,
  _me: CommunityPresenceMember,
  _listener: (online: CommunityPresenceMember[]) => void
): { unsubscribe: () => void; updateActivity: (activity: string | undefined) => void } {
  return { unsubscribe: () => {}, updateActivity: () => {} };
}
