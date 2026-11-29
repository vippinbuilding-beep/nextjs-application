"use client";

import { CreatorMemberAreaPanel } from "@/components/member-area/creator-member-area-panel";
import { useCreatorPanelGuard } from "@/hooks/use-creator-panel-guard";
import { ScreenLoading } from "@vippin/ui/screen-loading";

export default function CreatorMemberAreaPage() {
  const { user, loading } = useCreatorPanelGuard();

  if (loading || !user) {
    return <ScreenLoading />;
  }

  return <CreatorMemberAreaPanel />;
}
