import { RecordingCover } from "@/components/recordings/recording-cover";
import { memberGradientClass } from "@/lib/member-area/look";
import { cn } from "@vippin/ui/lib/utils";

export type MemberVideoArtRingSize = "sm" | "md" | "lg";

export interface MemberVideoArtProps {
  recordingId: string;
  coverPath?: string | null;
  /** Optional title overlaid at the bottom-left with a dark scrim for contrast. */
  title?: string;
  /** Optional pill badge at the top-left (e.g. "Novo"). */
  badge?: string;
  /** Optional watch progress percentage (0–100) rendered as a thin bottom bar. */
  progressPercent?: number | null;
  /** Adjusts the decorative translucent ring thickness for thumbnail, card, or hero sizes. */
  ringSize?: MemberVideoArtRingSize;
  /** Overrides the default 16:9 aspect ratio (e.g. when filling a hero container). */
  aspectClassName?: string;
  sizes?: string;
  priority?: boolean;
  className?: string;
}

const RING_STYLES: Record<MemberVideoArtRingSize, string> = {
  sm: "-right-[32%] -top-[36%] size-[125%] border-[10px]",
  md: "-right-[28%] -top-[34%] size-[120%] border-[22px]",
  lg: "-right-[18%] -top-[38%] size-[92%] border-[36px] sm:size-[78%] sm:border-[44px]",
};

/**
 * 16:9 artwork for member area videos: renders the uploaded cover when present,
 * or a stable gradient seeded by `recordingId` with a large translucent ring.
 */
export function MemberVideoArt({
  recordingId,
  coverPath,
  title,
  badge,
  progressPercent,
  ringSize = "md",
  aspectClassName = "aspect-video",
  sizes,
  priority = false,
  className,
}: MemberVideoArtProps) {
  const hasCover = Boolean(coverPath);
  const clampedProgress =
    progressPercent != null && Number.isFinite(progressPercent) && progressPercent > 0
      ? Math.min(100, Math.max(0, progressPercent))
      : null;

  return (
    <span
      className={cn(
        "relative block w-full overflow-hidden rounded-2xl",
        aspectClassName,
        !hasCover && memberGradientClass(recordingId),
        className
      )}
    >
      {hasCover ? (
        <RecordingCover
          recordingId={recordingId}
          coverPath={coverPath}
          sizes={sizes}
          priority={priority}
          className="aspect-auto size-full rounded-none"
        />
      ) : (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute rounded-full border-white/15",
            RING_STYLES[ringSize]
          )}
        />
      )}

      {badge && (
        <span className="pointer-events-none absolute top-3 left-3 z-10 inline-flex items-center rounded-full bg-black/75 px-2.5 py-0.5 text-xs font-medium text-white">
          {badge}
        </span>
      )}

      {title && (
        <>
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-3/4 bg-gradient-to-t from-black/80 via-black/45 to-transparent"
          />
          <span className="pointer-events-none absolute inset-x-3.5 bottom-3 z-10 line-clamp-2 text-base font-semibold leading-snug tracking-[-0.015em] text-white break-words">
            {title}
          </span>
        </>
      )}

      {clampedProgress !== null && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-1 bg-white/20"
        >
          <span
            className="block h-full origin-left bg-primary transition-transform duration-300 ease-spring-soft"
            style={{ transform: `scaleX(${clampedProgress / 100})` }}
          />
        </span>
      )}
    </span>
  );
}
