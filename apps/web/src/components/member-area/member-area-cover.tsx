import { Users } from "lucide-react";
import Image from "next/image";

import { getMemberAreaCoverUrl } from "@/lib/supabase/storage";
import { cn } from "@vippin/ui/lib/utils";

interface MemberAreaCoverProps {
  areaId: string;
  coverPath?: string | null;
  /** Prévia local (arquivo escolhido, ainda não enviado). */
  previewUrl?: string | null;
  className?: string;
  sizes?: string;
  priority?: boolean;
  alt?: string;
}

/** Capa da área (16:9) ou um ícone quando não há imagem. */
export function MemberAreaCover({
  areaId,
  coverPath,
  previewUrl,
  className,
  sizes = "(min-width: 1024px) 640px, 100vw",
  priority = false,
  alt = "",
}: MemberAreaCoverProps) {
  const src = previewUrl ?? (coverPath ? getMemberAreaCoverUrl(areaId, coverPath) : null);

  return (
    <span
      className={cn(
        "bg-secondary relative block aspect-video w-full overflow-hidden rounded-3xl",
        className
      )}
    >
      {src ? (
        previewUrl ? (
          // Prévia de blob: o otimizador do Next não lê blob: URLs.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={alt} className="absolute inset-0 size-full object-cover" />
        ) : (
          <Image
            src={src}
            alt={alt}
            fill
            sizes={sizes}
            priority={priority}
            className="object-cover"
          />
        )
      ) : (
        <span className="text-muted-foreground absolute inset-0 flex items-center justify-center">
          <Users className="size-10" aria-hidden />
        </span>
      )}
    </span>
  );
}
