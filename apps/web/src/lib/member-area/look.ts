/**
 * Visual helpers of the member area redesign (18/12). The member area has its
 * own dark palette (`.member-area` in `@vippin/ui/styles/globals.css`) with
 * six gradients used as video artwork when there is no cover.
 */

/** Literal class names so Tailwind keeps them (one per `--member-gradient-N`). */
export const MEMBER_GRADIENT_CLASSES = [
  "bg-member-gradient-1",
  "bg-member-gradient-2",
  "bg-member-gradient-3",
  "bg-member-gradient-4",
  "bg-member-gradient-5",
  "bg-member-gradient-6",
] as const;

export type MemberGradientClass = (typeof MEMBER_GRADIENT_CLASSES)[number];

/** Stable gradient for a seed (use the video id): same video, same colors. */
export function memberGradientClass(seed: string): MemberGradientClass {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return MEMBER_GRADIENT_CLASSES[hash % MEMBER_GRADIENT_CLASSES.length]!;
}

/**
 * Focus route = the video watch page (`/@{creator}/membros/videos/{slug}`).
 * There the shell hides its side columns and the page takes the full width.
 */
export function isMemberFocusRoute(pathname: string, creatorSlug: string): boolean {
  const creator = creatorSlug.replace(/^@/, "");
  const prefix = `/@${creator}/membros/videos/`;
  if (!pathname.startsWith(prefix)) return false;
  const rest = pathname.slice(prefix.length).replace(/\/$/, "");
  return rest.length > 0 && !rest.includes("/");
}

/**
 * Up to two initials for an area without a logo, from the first words that
 * have letters or digits ("SME - Seleção" → "SS", never "S-").
 */
export function areaInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  return words
    .slice(0, 2)
    .map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? "")
    .join("")
    .toUpperCase();
}

export interface MemberListGroup<T> {
  title: string;
  online: boolean;
  people: T[];
}

/**
 * Discord-style member list: online people grouped by role (the creator first,
 * then plans in alphabetical order, then members without a plan), and everyone
 * offline in one last group.
 */
export function groupMemberList<T extends { id: string; isOwner: boolean; role?: string; name: string }>(
  people: readonly T[],
  onlineIds: ReadonlySet<string>,
): MemberListGroup<T>[] {
  const byRole = new Map<string, T[]>();
  const offline: T[] = [];
  for (const person of people) {
    if (!onlineIds.has(person.id)) {
      offline.push(person);
      continue;
    }
    const role = person.isOwner ? "Criador" : person.role?.trim() || "Membros";
    byRole.set(role, [...(byRole.get(role) ?? []), person]);
  }
  const rank = (role: string) => (role === "Criador" ? 0 : role === "Membros" ? 2 : 1);
  const groups: MemberListGroup<T>[] = [...byRole.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, "pt-BR"))
    .map(([title, list]) => ({ title, online: true, people: list }));
  if (offline.length) groups.push({ title: "Offline", online: false, people: offline });
  return groups;
}
