import Image from "next/image";

import { getMemberEventCoverUrl } from "@/components/member-events/member-event-cover";
import { memberGradientClass } from "@/lib/member-area/look";
import { cn } from "@vippin/ui/lib/utils";

export type MemberEventArtRingSize = "sm" | "md" | "lg";

export interface MemberEventArtProps {
  eventId: string;
  coverPath?: string | null;
  /** Title shown inside the gray gradient artwork when the event has no cover. */
  fallbackTitle?: string;
  /** Decorative ring scale for thumbnail, card, or hero sizes. */
  ringSize?: MemberEventArtRingSize;
  /** Overrides the default 16:9 aspect ratio (e.g. when filling a hero container). */
  aspectClassName?: string;
  sizes?: string;
  priority?: boolean;
  className?: string;
  imageClassName?: string;
}

const RING_STYLES: Record<MemberEventArtRingSize, string> = {
  sm: "-right-[32%] -top-[36%] size-[125%] border-[10px]",
  md: "-right-[28%] -top-[34%] size-[120%] border-[22px]",
  lg: "-right-[18%] -top-[38%] size-[92%] border-[36px] sm:size-[78%] sm:border-[44px]",
};

/**
 * 16:9 artwork for member events: renders the uploaded cover when present,
 * or a stable monochrome graphite gradient seeded by `eventId` (optionally with
 * the event title when used as a standalone card cover).
 */
export function MemberEventArt({
  eventId,
  coverPath,
  fallbackTitle,
  ringSize = "md",
  aspectClassName = "aspect-video",
  sizes = "(min-width: 1024px) 640px, 100vw",
  priority = false,
  className,
  imageClassName,
}: MemberEventArtProps) {
  const src = coverPath ? getMemberEventCoverUrl(eventId, coverPath) : null;

  return (
    <span
      className={cn(
        "relative block w-full overflow-hidden rounded-xl",
        aspectClassName,
        !src && memberGradientClass(eventId),
        className
      )}
    >
      {src ? (
        <Image
          src={src}
          alt=""
          fill
          sizes={sizes}
          priority={priority}
          unoptimized
          className={cn("object-cover", imageClassName)}
        />
      ) : (
        <>
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute rounded-full border-white/12",
              RING_STYLES[ringSize]
            )}
          />
          {fallbackTitle && (
            <span className="pointer-events-none absolute inset-x-3 top-3 line-clamp-2 text-sm font-semibold leading-snug tracking-[-0.015em] text-white/90 break-words">
              {fallbackTitle}
            </span>
          )}
        </>
      )}
    </span>
  );
}
