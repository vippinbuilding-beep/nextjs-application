import Image from "next/image";

import { getMemberEventCoverUrl } from "@/components/member-events/member-event-cover";
import { memberGradientClass } from "@/lib/member-area/look";
import { cn } from "@vippin/ui/lib/utils";

export interface MemberEventArtProps {
  eventId: string;
  coverPath?: string | null;
  /** Local object URL preview before the cover is uploaded. */
  previewUrl?: string | null;
  /** Title shown inside the gray gradient artwork when the event has no cover. */
  fallbackTitle?: string;
  /** Overrides the default 16:9 aspect ratio (e.g. when filling a hero container). */
  aspectClassName?: string;
  sizes?: string;
  priority?: boolean;
  className?: string;
  imageClassName?: string;
}

/**
 * 16:9 artwork for member events: renders the uploaded cover when present,
 * or a stable monochrome graphite gradient seeded by `eventId` (optionally with
 * the event title when used as a standalone card cover).
 */
export function MemberEventArt({
  eventId,
  coverPath,
  previewUrl,
  fallbackTitle,
  aspectClassName = "aspect-video",
  sizes = "(min-width: 1024px) 640px, 100vw",
  priority = false,
  className,
  imageClassName,
}: MemberEventArtProps) {
  const src = previewUrl ?? (coverPath ? getMemberEventCoverUrl(eventId, coverPath) : null);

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
          {fallbackTitle && (
            <span className="pointer-events-none absolute inset-x-3 top-3 line-clamp-2 text-sm font-semibold leading-snug tracking-[-0.015em] text-foreground/90 break-words">
              {fallbackTitle}
            </span>
          )}
        </>
      )}
    </span>
  );
}
