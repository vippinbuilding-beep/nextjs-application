"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { UserAvatar } from "@/components/ui/user-avatar";
import { groupMemberList } from "@/lib/member-area/look";
import type { CommunityPerson, CommunityPresenceMember } from "@vippin/core/models/community";
import { communityRepository } from "@vippin/supabase/factories/repository-factory";
import { cn } from "@vippin/ui/lib/utils";

interface OnlineMembersCardProps {
  areaId: string;
  members: CommunityPresenceMember[];
}

/**
 * Right-rail member list, Discord style: everyone in the area, online people
 * grouped by role (creator, then plans) with what they are doing, and the
 * offline ones dimmed at the end.
 */
export function OnlineMembersCard({ areaId, members: online }: OnlineMembersCardProps) {
  const [people, setPeople] = useState<CommunityPerson[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    communityRepository
      .listMembers(areaId, 0, "")
      .then((page) => {
        if (cancelled) return;
        setPeople(page.people);
        setHasMore(page.hasMore);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [areaId]);

  const loadMore = useCallback(async () => {
    setLoadingMore(true);
    try {
      const page = await communityRepository.listMembers(areaId, people.filter((p) => !p.isOwner).length, "");
      setPeople((current) => {
        const known = new Set(current.map((p) => p.id));
        return [...current, ...page.people.filter((p) => !known.has(p.id))];
      });
      setHasMore(page.hasMore);
    } catch {
      // keeps the list as it is; the button stays to try again
    } finally {
      setLoadingMore(false);
    }
  }, [areaId, people]);

  const activityById = useMemo(() => new Map(online.map((m) => [m.userId, m.activity])), [online]);
  const groups = useMemo(() => {
    const known = new Set(people.map((p) => p.id));
    // Someone online beyond the loaded page still shows up.
    const extra: CommunityPerson[] = online
      .filter((m) => !known.has(m.userId))
      .map((m) => ({ id: m.userId, name: m.name, avatarPath: m.avatarPath, avatarUrl: m.avatarUrl, isOwner: m.isOwner }));
    return groupMemberList([...people, ...extra], new Set(online.map((m) => m.userId)));
  }, [people, online]);

  if (groups.length === 0) return null;

  return (
    <section aria-label="Membros" className="flex flex-col gap-5">
      {groups.map((group) => (
        <div key={group.title} className="flex flex-col gap-1.5">
          <h3 className="text-muted-foreground text-[13px] font-medium">
            {group.title} <span className="tabular-nums">— {group.people.length}</span>
          </h3>
          <ul className="flex flex-col">
            {group.people.map((person) => {
              const activity = group.online ? activityById.get(person.id) : undefined;
              return (
                <li
                  key={person.id}
                  className={cn(
                    "-mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-opacity duration-200",
                    !group.online && "opacity-40 mouse:hover:opacity-80",
                  )}
                >
                  <span className="relative shrink-0">
                    <UserAvatar
                      userId={person.id}
                      name={person.name}
                      avatarPath={person.avatarPath}
                      avatarUrl={person.avatarUrl}
                      size="sm"
                    />
                    {group.online && (
                      <span
                        aria-hidden
                        className="bg-success ring-sidebar absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2"
                      />
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-foreground truncate text-sm font-medium">{person.name}</span>
                    {activity && <span className="text-muted-foreground truncate text-[13px]">{activity}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      {hasMore && (
        <button
          type="button"
          onClick={() => void loadMore()}
          disabled={loadingMore}
          className="text-muted-foreground hover:text-foreground w-fit text-[13px] font-medium transition-colors disabled:opacity-60"
        >
          {loadingMore ? "Carregando..." : "Mostrar mais"}
        </button>
      )}
    </section>
  );
}
