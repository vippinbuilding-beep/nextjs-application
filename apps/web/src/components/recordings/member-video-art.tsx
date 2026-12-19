import { RecordingCover } from "@/components/recordings/recording-cover";
import { memberGradientClass } from "@/lib/member-area/look";
import { cn } from "@vippin/ui/lib/utils";

export interface MemberVideoArtProps {
  recordingId: string;
  coverPath?: string | null;
  /** Local object URL preview before the cover is uploaded. */
  previewUrl?: string | null;
  /** Optional watch progress percentage (0–100) rendered as a thin bottom bar. */
  progressPercent?: number | null;
  /** Overrides the default 16:9 aspect ratio (e.g. when filling a hero container). */
  aspectClassName?: string;
  sizes?: string;
  priority?: boolean;
  className?: string;
}

/**
 * 16:9 artwork for member area videos: renders the uploaded cover when present,
 * or a stable gradient seeded by `recordingId`.
 */
export function MemberVideoArt({
  recordingId,
  coverPath,
  previewUrl,
  progressPercent,
  aspectClassName = "aspect-video",
  sizes,
  priority = false,
  className,
}: MemberVideoArtProps) {
  const hasCover = Boolean(previewUrl || coverPath);
  const clampedProgress =
    progressPercent != null && Number.isFinite(progressPercent) && progressPercent > 0
      ? Math.min(100, Math.max(0, progressPercent))
      : null;

  return (
    <span
      className={cn(
        "relative block w-full overflow-hidden rounded-xl",
        aspectClassName,
        !hasCover && memberGradientClass(recordingId),
        className
      )}
    >
      {hasCover ? (
        <RecordingCover
          recordingId={recordingId}
          coverPath={coverPath}
          previewUrl={previewUrl}
          sizes={sizes}
          priority={priority}
          className="aspect-auto size-full rounded-none"
        />
      ) : null}

      {clampedProgress !== null && (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 z-20 h-1",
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
  );
}
