"use client";

import { CreatorEventsPanel } from "@/components/member-events/creator-events-panel";
import { useCreatorPanelGuard } from "@/hooks/use-creator-panel-guard";
import { ScreenLoading } from "@vippin/ui/screen-loading";

export default function NewCreatorEventPage() {
  const { user, loading } = useCreatorPanelGuard();
  if (loading || !user) return <ScreenLoading />;
  return <CreatorEventsPanel mode={{ kind: "new" }} />;
}
