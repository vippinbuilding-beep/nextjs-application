"use client";

import { ImagePlus } from "lucide-react";
import Image from "next/image";
import { useRef, useState, type ReactNode } from "react";

import { getMemberAreaBannerUrl, getMemberAreaCoverUrl } from "@/lib/supabase/storage";
import { toast } from "@/lib/toast";
import { MEMBER_AREA_COVER_ACCEPT, MEMBER_AREA_LIMITS } from "@vippin/core/domain/member-area";
import { memberAreaRepository } from "@vippin/supabase/factories/repository-factory";
import { cn } from "@vippin/ui/lib/utils";
import { CROP_COVER, useImageCrop } from "@/components/ui/image-crop-dialog";

interface AreaBannerProps {
  areaId: string;
  bannerPath?: string;
  coverPath?: string;
  isOwner: boolean;
  /** Area name + menu, drawn over the banner. */
  children: ReactNode;
}

/**
 * Top of the sidebar, like a Discord server header: the banner (or the cover,
 * while there is no banner) with the area name right below it, never over the
 * image (a logo in the art would collide with the text). The creator
 * swaps only this image with the button on the banner.
 */
export function AreaBanner({ areaId, bannerPath: initialBanner, coverPath, isOwner, children }: AreaBannerProps) {
  const { withCrop, cropDialog } = useImageCrop();
  const [bannerPath, setBannerPath] = useState(initialBanner);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const src = bannerPath
    ? getMemberAreaBannerUrl(areaId, bannerPath)
    : coverPath
      ? getMemberAreaCoverUrl(areaId, coverPath)
      : null;

  async function upload(file: File) {
    if (!file.type.startsWith("image/")) {
      toast.error("O banner precisa ser uma imagem.");
      return;
    }
    if (file.size > MEMBER_AREA_LIMITS.coverMaxBytes) {
      toast.error("Imagem muito grande (máximo 5 MB).");
      return;
    }
    setUploading(true);
    try {
      const area = await memberAreaRepository.uploadBanner(areaId, file);
      setBannerPath(area.bannerPath);
      toast.success("Banner atualizado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível trocar o banner.");
    } finally {
      setUploading(false);
    }
  }

  const changeButton = isOwner && (
    <>
      {cropDialog}
      <input
        ref={inputRef}
        type="file"
        accept={MEMBER_AREA_COVER_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) withCrop(CROP_COVER, (cropped) => cropped && void upload(cropped))(file);
        }}
      />
      <button
        type="button"
        disabled={uploading}
        onClick={() => inputRef.current?.click()}
        className={cn(
          "focus-visible:ring-ring/30 flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium outline-none transition-[opacity,background-color] focus-visible:ring-4 disabled:opacity-60",
          src
            ? "absolute right-2 bottom-2 bg-black/70 text-white mouse:opacity-0 mouse:group-hover:opacity-100 mouse:group-focus-within:opacity-100 hover:bg-black/85"
            : "text-muted-foreground hover:text-foreground mt-1 -ml-1",
        )}
      >
        <ImagePlus className="size-4" aria-hidden />
        {uploading ? "Enviando..." : src ? "Trocar banner" : "Adicionar banner"}
      </button>
    </>
  );

  if (!src) {
    return (
      <div className="px-4 pt-4">
        {children}
        {changeButton}
      </div>
    );
  }
  return (
    <div>
      <div className="group relative aspect-video w-full overflow-hidden">
        <Image src={src} alt="" fill sizes="240px" className="object-cover" />
        {changeButton}
      </div>
      <div className="px-3 pt-3">{children}</div>
    </div>
  );
}
