"use client";

import { UserAvatar } from "@/components/ui/user-avatar";
import type { CommunityPresenceMember } from "@vippin/core/models/community";

const ONLINE_VISIBLE_LIMIT = 8;

interface OnlineMembersCardProps {
  members: CommunityPresenceMember[];
}

/**
 * Right-rail "Online agora" section showing up to 8 active members in the area
 * with a live indicator dot and their current activity.
 */
export function OnlineMembersCard({ members }: OnlineMembersCardProps) {
  if (members.length === 0) return null;

  const visible = members.slice(0, ONLINE_VISIBLE_LIMIT);
  const remaining = members.length - visible.length;

  return (
    <section aria-label="Online agora" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-muted-foreground">Online agora</h3>
        <span className="text-xs font-medium text-muted-foreground tabular-nums">
          {members.length}
        </span>
      </div>

      <ul className="flex flex-col gap-2.5">
        {visible.map((member) => (
          <li key={member.userId} className="flex items-center gap-2.5">
            <span className="relative shrink-0">
              <UserAvatar
                userId={member.userId}
                name={member.name}
                avatarPath={member.avatarPath}
                avatarUrl={member.avatarUrl}
                size="sm"
              />
              <span
                aria-hidden
                className="bg-success ring-sidebar absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2"
              />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">
                {member.name}
              </p>
              {member.activity && (
                <p className="truncate text-xs text-muted-foreground">
                  {member.activity}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>

      {remaining > 0 && (
        <p className="text-xs text-muted-foreground tabular-nums">
          e mais {remaining}
        </p>
      )}
    </section>
  );
}
