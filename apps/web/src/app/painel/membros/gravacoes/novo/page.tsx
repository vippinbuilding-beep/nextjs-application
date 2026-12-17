"use client";

import { CreatorRecordingsPanel } from "@/components/recordings/creator-recordings-panel";
import { useCreatorPanelGuard } from "@/hooks/use-creator-panel-guard";
import { ScreenLoading } from "@vippin/ui/screen-loading";

export default function NewCreatorRecordingPage() {
  const { user, loading } = useCreatorPanelGuard();
  if (loading || !user) return <ScreenLoading />;
  return <CreatorRecordingsPanel mode={{ kind: "new" }} />;
}
