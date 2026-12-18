import type { CommunityPresenceMember } from "../models/community";

export function mergePresence(
  state: Record<string, CommunityPresenceMember[]>
): CommunityPresenceMember[] {
  const members = new Map<string, CommunityPresenceMember>();
  for (const [key, sessions] of Object.entries(state)) {
    for (const member of sessions) {
      if (member.userId !== key || typeof member.name !== "string") continue;
      members.set(key, member);
    }
  }
  return [...members.values()].sort(
    (a, b) => Number(b.isOwner) - Number(a.isOwner) || a.name.localeCompare(b.name, "pt-BR")
  );
}
