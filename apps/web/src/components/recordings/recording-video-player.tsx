"use client";

import dynamic from "next/dynamic";

import type { VideoPlayerProps } from "@/components/recordings/video-player";

const DynamicVideoPlayer = dynamic(
  () =>
    import("@/components/recordings/video-player").then((mod) => ({
      default: mod.VideoPlayer,
    })),
  {
    ssr: false,
    loading: () => (
      <div
        className="bg-secondary aspect-video w-full animate-pulse rounded-2xl"
        aria-label="Carregando player de vídeo"
      />
    ),
  }
);

/** Lazy-loaded video player wrapper with reserved 16:9 space to prevent CLS. */
export function RecordingVideoPlayer(props: VideoPlayerProps) {
  return <DynamicVideoPlayer {...props} />;
}
