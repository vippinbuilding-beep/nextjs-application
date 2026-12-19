"use client";

import { useParams } from "next/navigation";

import { CreatorEventsPanel } from "@/components/member-events/creator-events-panel";
import { useCreatorPanelGuard } from "@/hooks/use-creator-panel-guard";
import { ScreenLoading } from "@vippin/ui/screen-loading";

export default function EditCreatorEventPage() {
  const { id } = useParams<{ id: string }>();
  const { user, loading } = useCreatorPanelGuard();
  if (loading || !user) return <ScreenLoading />;
  return <CreatorEventsPanel mode={{ kind: "edit", eventId: id }} />;
}
