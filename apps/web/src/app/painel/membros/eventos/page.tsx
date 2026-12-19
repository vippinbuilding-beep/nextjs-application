"use client";

import { Suspense } from "react";

import { CreatorEventsPanel } from "@/components/member-events/creator-events-panel";
import { useCreatorPanelGuard } from "@/hooks/use-creator-panel-guard";
import { ScreenLoading } from "@vippin/ui/screen-loading";

export default function CreatorEventsPage() {
  const { user, loading } = useCreatorPanelGuard();
  if (loading || !user) return <ScreenLoading />;
  return (
    <Suspense fallback={<ScreenLoading />}>
      <CreatorEventsPanel mode={{ kind: "list" }} />
    </Suspense>
  );
}
