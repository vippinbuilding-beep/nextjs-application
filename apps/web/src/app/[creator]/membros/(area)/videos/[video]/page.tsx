import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { MemberRecordingView } from "@/components/recordings/member-recording-view";
import { parseCreatorSlug } from "@/lib/public-page-data";
import { recordingPublicPath } from "@/lib/recordings/format";
import { getRecordingForViewer } from "@/lib/recordings/recordings-server";

export const metadata: Metadata = {
  title: "Vídeo",
  robots: { index: false, follow: false },
};

interface MemberRecordingPageProps {
  params: Promise<{ creator: string; video: string }>;
}

/**
 * Recording watch page inside the member area.
 * Redirects viewers without access to the public recording page.
 */
export default async function MemberRecordingPage({ params }: MemberRecordingPageProps) {
  const { creator, video } = await params;
  const creatorSlug = parseCreatorSlug(creator);
  const recordingSlug = decodeURIComponent(video);

  const result = await getRecordingForViewer(creatorSlug, recordingSlug);
  if (!result) notFound();

  if (result.access === "none" || !result.recording) {
    redirect(
      recordingPublicPath(result.publicRecording.creatorSlug, result.publicRecording.slug)
    );
  }

  return (
    <MemberRecordingView
      recording={result.recording}
      access={result.access}
      creatorSlug={result.publicRecording.creatorSlug}
    />
  );
}
