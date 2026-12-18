"use client";

import { Play } from "lucide-react";
import { useState } from "react";

import type { MemberAreaMedia } from "@vippin/core/models/member-area";
import { cn } from "@vippin/ui/lib/utils";

interface MediaGalleryProps {
  items: MemberAreaMedia[];
}

/**
 * Galeria da apresentação: a mídia escolhida em 16:9 e as miniaturas embaixo
 * (rolam de lado no celular). Vídeo só carrega os metadados até tocar.
 */
export function MediaGallery({ items }: MediaGalleryProps) {
  const [selectedId, setSelectedId] = useState(items[0]?.id);
  const selected = items.find((item) => item.id === selectedId) ?? items[0];
  if (!selected) return null;

  return (
    <div className="flex flex-col gap-3">
      <div className="bg-secondary relative aspect-video w-full overflow-hidden rounded-xl">
        {selected.kind === "video" ? (
          <video
            // Nova chave = novo vídeo do zero (não herda o tempo do anterior).
            key={selected.id}
            src={selected.src}
            poster={selected.posterSrc}
            controls
            playsInline
            preload="metadata"
            aria-label={selected.alt}
            className="absolute inset-0 size-full bg-black object-contain"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- a URL final virá do Storage (signed URL curta).
          <img src={selected.src} alt={selected.alt} className="absolute inset-0 size-full object-cover" />
        )}
      </div>

      {items.length > 1 && (
        <ul
          aria-label="Mídias da área"
          className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 py-1 [scrollbar-width:none]"
        >
          {items.map((item) => {
            const isSelected = item.id === selected.id;
            const thumb = item.kind === "video" ? item.posterSrc : item.src;
            return (
              <li key={item.id} className="shrink-0 snap-start">
                <button
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  aria-pressed={isSelected}
                  aria-label={item.kind === "video" ? `Vídeo: ${item.alt}` : item.alt}
                  className={cn(
                    "bg-secondary relative block aspect-video w-28 overflow-hidden rounded-lg outline-none sm:w-32",
                    "interactive-press transition-[opacity] duration-200",
                    "focus-visible:ring-ring focus-visible:ring-4",
                    isSelected ? "ring-foreground ring-2" : "opacity-70 hover:opacity-100"
                  )}
                >
                  {thumb && (
                    // eslint-disable-next-line @next/next/no-img-element -- miniatura pequena; mesma origem da mídia.
                    <img src={thumb} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
                  )}
                  {item.kind === "video" && (
                    <span className="absolute inset-0 flex items-center justify-center">
                      <span className="bg-background/90 text-foreground flex size-8 items-center justify-center rounded-full">
                        <Play className="size-4 translate-x-px fill-current" aria-hidden />
                      </span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
