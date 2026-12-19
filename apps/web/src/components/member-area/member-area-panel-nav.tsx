"use client";

import { ArrowUpRight, Eye } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { MemberAreaTabs } from "@/components/community/shell/member-area-tabs";
import { activePanelTab, MEMBER_AREA_PANEL_TABS } from "@/lib/member-area/panel-nav";
import { buyerPreviewHref } from "@/lib/member-area/viewer-mode";
import { memberAreaHomePath } from "@vippin/core/domain/member-area";
import { Button } from "@vippin/ui/button";

/**
 * Navigation of the member area inside the creator panel: one bar of tabs for
 * every part (settings sections, events, videos) and the shortcuts to open
 * the area or see it as a buyer. Sticks to the top while scrolling.
 */
export function MemberAreaPanelNav({ creatorSlug }: { creatorSlug?: string | null }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const active = activePanelTab(pathname, searchParams.get("aba"));
  const tabs = MEMBER_AREA_PANEL_TABS.map((tab) => ({ label: tab.label, href: tab.href, active: tab.id === active }));

  return (
    <div className="bg-background/95 sticky top-0 z-30 -mx-5 flex flex-col gap-3 px-5 py-3 sm:-mx-8 sm:px-8 lg:-mx-12 lg:px-12 xl:flex-row xl:items-center xl:justify-between">
      <div className="-mx-1 overflow-x-auto px-1 pb-0.5">
        <MemberAreaTabs
          tabs={tabs}
          className="mx-0"
          shallow={(href) => pathname === "/painel/membros" && href.startsWith("/painel/membros") && !href.startsWith("/painel/membros/")}
        />
      </div>
      {creatorSlug && (
        <div className="flex shrink-0 items-center gap-1">
          <Button asChild variant="ghost">
            <Link href={buyerPreviewHref(creatorSlug)}>
              <Eye className="size-4" />
              Ver como comprador
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={memberAreaHomePath(creatorSlug)}>
              Abrir área
              <ArrowUpRight className="size-4" />
            </Link>
          </Button>
        </div>
      )}
    </div>
  );
}
