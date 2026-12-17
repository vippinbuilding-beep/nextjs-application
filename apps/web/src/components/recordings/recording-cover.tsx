import { Film } from "lucide-react";
import Image from "next/image";

import { recordingCoverPath } from "@/lib/recordings/api-contract";
import { cn } from "@vippin/ui/lib/utils";

interface RecordingCoverProps {
  recordingId: string;
  /** Storage path for cache-busting when available (creator/member views). */
  coverPath?: string | null;
  /** Used when only `PublicRecording.hasCover` is known. */
  hasCover?: boolean;
  /** Local object URL preview before upload. */
  previewUrl?: string | null;
  className?: string;
  sizes?: string;
  priority?: boolean;
  alt?: string;
}

export function getRecordingCoverUrl(recordingId: string, coverPath?: string | null): string {
  const base = recordingCoverPath(recordingId);
  return coverPath ? `${base}?v=${encodeURIComponent(coverPath)}` : base;
}

/**
 * 16:9 recording cover image or subtle placeholder icon.
 * Uses `unoptimized` because the cover route redirects to a short-lived signed URL.
 */
export function RecordingCover({
  recordingId,
  coverPath,
  hasCover,
  previewUrl,
  className,
  sizes = "(min-width: 1024px) 640px, 100vw",
  priority = false,
  alt = "",
}: RecordingCoverProps) {
  const shouldLoadRemote = Boolean(coverPath) || Boolean(hasCover);
  const src = previewUrl ?? (shouldLoadRemote ? getRecordingCoverUrl(recordingId, coverPath) : null);

  return (
    <span
      className={cn(
        "bg-secondary relative block aspect-video w-full overflow-hidden rounded-2xl",
        className
      )}
    >
      {src ? (
        <Image
          src={src}
          alt={alt}
          fill
          sizes={sizes}
          priority={priority}
          unoptimized
          className="object-cover"
        />
      ) : (
        <span className="text-muted-foreground absolute inset-0 flex items-center justify-center">
          <Film className="size-8" aria-hidden />
        </span>
      )}
    </span>
  );
}
