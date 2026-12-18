import { MEMBER_AREA_MEDIA_LIMITS, validateMediaUpload } from "@vippin/core/domain/member-area-media";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { SupabaseMemberAreaMediaRepository } from "@vippin/supabase/infrastructure/supabase/supabase-member-area-media-repository";
import type { CompleteMediaUploadRequest } from "@/lib/member-area/media-contract";
import { mediaBucket, mediaError, withMediaOwner } from "@/lib/member-area/media-server";

async function inspect(path: string) {
  const { data } = await mediaBucket().info(path);
  if (!data) return null;
  return {
    mime: data.metadata?.mimetype ?? data.contentType,
    size: Number(data.metadata?.size ?? data.size),
  };
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string; mediaId: string }> }) {
  const { id, mediaId } = await params;
  return withMediaOwner(id, async ({ areaId, items }) => {
    const item = items.find(row => row.id === mediaId);
    if (!item) return mediaError("Item não encontrado.", 404);
    if (item.status !== "uploading") return mediaError("Envio já confirmado.", 409);
    const body: CompleteMediaUploadRequest = await request.json().catch(() => null);
    if (typeof body?.alt !== "string" || [...body.alt].length > MEMBER_AREA_MEDIA_LIMITS.altMax) {
      return mediaError("Informe um texto alternativo de até 140 caracteres.");
    }
    const { alt, posterPath } = body;
    if (posterPath !== undefined) {
      const folder = item.storagePath.slice(0, item.storagePath.lastIndexOf("/") + 1);
      if (item.kind !== "video" || !["poster.jpg", "poster.png", "poster.webp"].some(name => folder + name === posterPath)) {
        return mediaError("Caminho da miniatura inválido.");
      }
      const poster = await inspect(posterPath);
      if (!poster || validateMediaUpload("image", poster.mime, poster.size, 0)) {
        return mediaError("Miniatura inválida.");
      }
    }
    const file = await inspect(item.storagePath);
    if (!file || file.mime !== item.mime || file.size !== item.sizeBytes ||
        validateMediaUpload(item.kind, file.mime, file.size, 0)) {
      return mediaError("O arquivo enviado não corresponde ao informado.");
    }
    const admin = new SupabaseMemberAreaMediaRepository(createSupabaseAdminClient());
    if (!await admin.complete(areaId, mediaId, alt, posterPath ?? null)) {
      return mediaError("O envio não está mais disponível.", 409);
    }
    return Response.json({ status: "ready" });
  });
}
