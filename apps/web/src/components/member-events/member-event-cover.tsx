import { CalendarDays } from "lucide-react";
import Image from "next/image";

import { cn } from "@vippin/ui/lib/utils";

interface MemberEventCoverProps {
  eventId: string;
  coverPath?: string | null;
  /** Prévia local (arquivo escolhido, ainda não enviado). */
  previewUrl?: string | null;
  className?: string;
  sizes?: string;
  priority?: boolean;
  alt?: string;
}

export function getMemberEventCoverUrl(eventId: string, coverPath: string): string {
  return `/api/member-events/${eventId}/cover?v=${encodeURIComponent(coverPath)}`;
}

/**
 * Capa do evento (16:9) ou um ícone. A rota da capa confere o acesso pelo
 * cookie, então a imagem não passa pelo otimizador do Next (`unoptimized`).
 */
export function MemberEventCover({
  eventId,
  coverPath,
  previewUrl,
  className,
  sizes = "(min-width: 1024px) 640px, 100vw",
  priority = false,
  alt = "",
}: MemberEventCoverProps) {
  const src = previewUrl ?? (coverPath ? getMemberEventCoverUrl(eventId, coverPath) : null);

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
          <CalendarDays className="size-8" aria-hidden />
        </span>
      )}
    </span>
  );
}
