"use client";

import Link from "next/link";

import { CoverTagBadge } from "@/components/member-area/cover-tag-badge";
import { MemberVideoArt } from "@/components/recordings/member-video-art";
import type { CoverTag } from "@/lib/member-area/cover-tag";
import { memberRecordingPath } from "@/lib/recordings/format";
import type { Recording } from "@vippin/core/models/recording";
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
  /** Single muted line shown below the title (e.g. "Novo", "45% assistido", "24 min"). */
  subtitle?: string | null;
  /** Optional watch progress (0–100) rendered as a thin bar at the bottom of the cover. */
  progressPercent?: number | null;
  sizes?: string;
  className?: string;
  /** Streaming-style tag on the cover ("Recente"). */
  tag?: CoverTag | null;
}

/**
 * Streaming-style 16:9 video card for horizontal shelves and the "Todos os vídeos" grid.
 * Hover zoom (`scale-[1.03]`) and brightening border are gated to mouse pointers only.
 */
export function MemberVideoCard({
  recording,
  creatorSlug,
  subtitle,
  progressPercent,
  sizes = "290px",
  className,
  tag,
}: MemberVideoCardProps) {
  const hasCover = Boolean(recording.coverPath);
  const clampedProgress =
    progressPercent != null && Number.isFinite(progressPercent) && progressPercent > 0
      ? Math.min(100, Math.max(0, progressPercent))
      : null;

  return (
    <Link
      href={memberRecordingPath(creatorSlug, recording.slug)}
      className={cn(
        "group flex flex-col gap-2.5 rounded-xl outline-none focus-visible:ring-4 focus-visible:ring-ring/30",
        className
      )}
    >
      <span className="relative block aspect-video w-full overflow-hidden rounded-xl border border-border transition-[border-color] duration-200 mouse:group-hover:border-foreground/30">
        <span className="block size-full transition-transform duration-300 ease-spring-soft mouse:group-hover:scale-[1.03]">
          <MemberVideoArt
            recordingId={recording.id}
            coverPath={recording.coverPath}
            aspectClassName="size-full"
            sizes={sizes}
            className="rounded-none"
          />
        </span>

        <CoverTagBadge tag={tag} className={clampedProgress !== null ? "bottom-1" : undefined} />

        {clampedProgress !== null && (
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-x-0 bottom-0 z-10 h-1",
              hasCover ? "bg-black/40" : "bg-foreground/15"
            )}
          >
            <span
              className={cn(
                "block h-full origin-left transition-transform duration-300 ease-spring-soft",
                hasCover ? "bg-white" : "bg-foreground"
              )}
              style={{ transform: `scaleX(${clampedProgress / 100})` }}
            />
          </span>
        )}
      </span>

      <span className="flex flex-col gap-1 px-0.5">
        <span className="line-clamp-2 text-base font-semibold leading-snug tracking-[-0.015em] text-foreground break-words">
          {recording.title}
        </span>
        {subtitle && (
          <span className="truncate text-sm text-muted-foreground tabular-nums">
            {subtitle}
          </span>
        )}
      </span>
    </Link>
  );
}
