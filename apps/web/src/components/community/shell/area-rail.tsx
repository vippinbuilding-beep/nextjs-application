import { Plus } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import { SiteLogo } from "@/components/ui/site-logo";
import { areaInitials, memberGradientClass } from "@/lib/member-area/look";
import { getMemberAreaLogoUrl } from "@/lib/supabase/storage";
import { memberRecordingsListPath } from "@/lib/recordings/format";
import { memberAreaRepository } from "@vippin/supabase/factories/repository-factory";
import { cn } from "@vippin/ui/lib/utils";

interface AreaLink {
  id: string;
  name: string;
  slug: string;
  logoPath?: string;
  unread: boolean;
}

export function useAreaLinks(userId?: string) {
  const [links, setLinks] = useState<AreaLink[]>([]);
  useEffect(() => {
    setLinks([]);
    if (!userId) return;
    let cancelled = false;
    Promise.all([
      memberAreaRepository.listMyMemberships(userId),
      memberAreaRepository.listMySummaries(),
    ]).then(([memberships, summaries]) => {
      if (cancelled) return;
      const unread = new Set(summaries.filter((item) => item.unreadCount > 0).map((item) => item.areaId));
      const areas = new Map<string, AreaLink>();
      for (const { area } of memberships) {
        if (!area.creatorSlug) continue;
        areas.set(area.id, {
          id: area.id,
          name: area.name,
          slug: area.creatorSlug,
          logoPath: area.logoPath,
          unread: unread.has(area.id),
        });
      }
      setLinks([...areas.values()]);
    }).catch(() => {
      // The current area remains available without the membership list.
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);
  return links;
}

const tile = "interactive-press relative flex size-10 shrink-0 items-center justify-center rounded-xl outline-none focus-visible:ring-4 focus-visible:ring-ring/30";

export function AreaRail({ current, links, onNavigate }: {
  current: AreaLink;
  links: AreaLink[];
  onNavigate: () => void;
}) {
  return (
    <nav
      aria-label="Minhas áreas"
      className="bg-background flex shrink-0 items-center gap-3 overflow-x-auto p-3 lg:w-16 lg:flex-col lg:overflow-y-auto lg:py-5"
    >
      <Link href="/" className={tile} onClick={onNavigate}>
        <SiteLogo size={40} showName={false} />
      </Link>
      <span aria-hidden className="bg-border h-8 w-px shrink-0 lg:h-px lg:w-8" />
      {[current, ...links.filter((area) => area.id !== current.id)].map((area) => {
        const active = area.id === current.id;
        const initials = areaInitials(area.name);
        return (
          <Link
            key={area.id}
            href={memberRecordingsListPath(area.slug)}
            title={area.name}
            aria-label={area.unread ? `${area.name}, mensagens não lidas` : area.name}
            aria-current={active ? "true" : undefined}
            onClick={onNavigate}
            className={cn(tile, "text-sm font-semibold transition-colors",
              area.logoPath
                ? cn("bg-card", active && "ring-foreground ring-2")
                : active
                  ? "bg-secondary text-secondary-foreground"
                  : cn(memberGradientClass(area.id), "text-foreground/80 mouse:hover:text-foreground"))}
          >
            {area.logoPath ? (
              <Image
                src={getMemberAreaLogoUrl(area.id, area.logoPath)}
                alt=""
                fill
                sizes="40px"
                className="rounded-xl object-cover"
              />
            ) : (
              <span>{initials}</span>
            )}
            {active && <span aria-hidden className="bg-foreground absolute -bottom-2.5 h-1 w-5 rounded-full lg:bottom-auto lg:-left-2.5 lg:h-5 lg:w-1" />}
            {area.unread && <span aria-hidden className="bg-member-live ring-background absolute -top-1 -right-1 size-3 rounded-full ring-2" />}
          </Link>
        );
      })}
      <Link href="/explorar" aria-label="Encontrar áreas" onClick={onNavigate}
        className={cn(tile, "bg-card text-muted-foreground hover:text-foreground transition-colors")}>
        <Plus className="size-5" aria-hidden />
      </Link>
    </nav>
  );
}
