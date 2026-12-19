"use client";

import { Suspense } from "react";

import { CreatorRecordingsPanel } from "@/components/recordings/creator-recordings-panel";
import { useCreatorPanelGuard } from "@/hooks/use-creator-panel-guard";
import { ScreenLoading } from "@vippin/ui/screen-loading";

export default function CreatorRecordingsPage() {
  const { user, loading } = useCreatorPanelGuard();
  if (loading || !user) return <ScreenLoading />;
  return (
    <Suspense fallback={<ScreenLoading />}>
      <CreatorRecordingsPanel mode={{ kind: "list" }} />
    </Suspense>
  );
}
