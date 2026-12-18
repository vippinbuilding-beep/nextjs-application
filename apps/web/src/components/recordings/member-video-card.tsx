"use client";

import { Star } from "lucide-react";
import Link from "next/link";

import { MemberVideoArt } from "@/components/recordings/member-video-art";
import { safeProgressPercent } from "@/hooks/use-recording-progress";
import {
  formatRatingAverage,
  formatRecordingDuration,
  memberRecordingPath,
} from "@/lib/recordings/format";
import type { Recording, RecordingProgress } from "@vippin/core/models/recording";
import { cn } from "@vippin/ui/lib/utils";

const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Returns true if the recording was published within the last 7 days. */
export function isRecentRecording(recording: Recording, nowMs: number): boolean {
  const referenceDate = recording.publishedAt ?? recording.createdAt;
  const elapsed = nowMs - referenceDate.getTime();
  return elapsed >= 0 && elapsed <= RECENT_WINDOW_MS;
}

export interface MemberVideoCardProps {
  recording: Recording;
  creatorSlug: string;
  isNew?: boolean;
  progress?: RecordingProgress;
  /** Called on mouse hover only (ignored on touch devices). */
  onMousePreview?: (recordingId: string) => void;
  sizes?: string;
  className?: string;
}

/**
 * Video card used in horizontal rows and the "Todos os vídeos" grid.
 * Displays 16:9 artwork with overlaid title, optional "Novo" tag, and metadata below.
 */
export function MemberVideoCard({
  recording,
  creatorSlug,
  isNew = false,
  progress,
  onMousePreview,
  sizes = "260px",
  className,
}: MemberVideoCardProps) {
  const duration = formatRecordingDuration(recording.durationSeconds);
  const hasRating = recording.ratingAverage != null && recording.ratingCount > 0;
  const percent = safeProgressPercent(progress, recording.durationSeconds);
  const progressLabel = progress?.completed
    ? "Visto"
    : percent != null && percent > 0
      ? `${percent}%`
      : null;

  return (
    <Link
      href={memberRecordingPath(creatorSlug, recording.slug)}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") {
          onMousePreview?.(recording.id);
        }
      }}
      className={cn(
        "group flex flex-col gap-2.5 rounded-2xl outline-none focus-visible:ring-4 focus-visible:ring-ring/30",
        className
      )}
    >
      <MemberVideoArt
        recordingId={recording.id}
        coverPath={recording.coverPath}
        title={recording.title}
        badge={isNew ? "Novo" : undefined}
        progressPercent={percent}
        sizes={sizes}
        className="interactive-lift"
      />

      {(duration || hasRating || progressLabel) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5 text-sm text-muted-foreground">
          <span className="flex items-center gap-3">
            {duration && <span>{duration}</span>}
            {progressLabel && (
              <span
                className={cn(
                  "tabular-nums",
                  progress?.completed ? "text-muted-foreground" : "font-medium text-primary"
                )}
              >
                {progressLabel}
              </span>
            )}
          </span>
          {hasRating && recording.ratingAverage != null && (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Star className="size-3.5 fill-primary text-primary" aria-hidden />
              <span className="font-medium text-foreground">
                {formatRatingAverage(recording.ratingAverage)}
              </span>
              <span>({recording.ratingCount})</span>
            </span>
          )}
        </div>
      )}
    </Link>
  );
}
