"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { liveJoinAction } from "@/lib/member-events/highlight";
import { memberEventPath } from "@vippin/core/domain/member-event";
import type { MemberEvent } from "@vippin/core/models/member-event";
import { memberEventRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { cn } from "@vippin/ui/lib/utils";

interface LiveJoinLinkProps {
  event: MemberEvent;
  creatorSlug: string;
  onNavigate?: () => void;
  className?: string;
}

/**
 * Main button of a live that is open now. The call link comes from the
 * `meet` route (only for who has access, only inside the join window); while
 * it loads or if there is none yet, the button goes to the event page.
 */
export function LiveJoinLink({ event, creatorSlug, onNavigate, className }: LiveJoinLinkProps) {
  const [meetUrl, setMeetUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setMeetUrl(null);
    memberEventRepository
      .getMeetLink(event.id)
      .then((link) => {
        if (!cancelled) setMeetUrl(link.url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [event.id]);

  const action = liveJoinAction(memberEventPath(creatorSlug, event.slug), meetUrl);
  return (
    <Button asChild className={cn("min-h-10", className)}>
      {action.external ? (
        <a href={action.href} target="_blank" rel="noopener noreferrer" onClick={onNavigate}>
          {action.label}
        </a>
      ) : (
        <Link href={action.href} onClick={onNavigate}>
          {action.label}
        </Link>
      )}
    </Button>
  );
}
